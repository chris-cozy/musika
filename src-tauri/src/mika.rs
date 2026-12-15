//! The floating portrait is a view of the same player. Only the main window
//! writes settings and decides whether the companion should be visible.
use crate::{api::Result, queue::Queue, Backend};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Instant,
};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

const WIDTH: f64 = 248.;
const HEIGHT: f64 = 296.;
// The portrait stays 214 × 242 at the top of the window as the card expands.
const EYE_Y: f64 = 105.;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionPlayback<'a> {
    playing: bool,
    loading: bool,
    pub quiet_ms: u64,
    current_track: Option<CurrentTrack<'a>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CurrentTrack<'a> {
    id: &'a str,
    title: &'a str,
    artist: &'a str,
    cover_art: &'a str,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    companion: bool,
    accent: String,
    idle: bool,
    sleep_minutes: u16,
    intensity: f64,
    follow_eyes: bool,
    reactions: bool,
    reactive: bool,
}

// One monotonic clock for both portraits, even while the windows are hidden.
// A seek or a pending play request isn't evidence that audio actually started.
struct QuietClock(Option<Instant>);
impl QuietClock {
    fn playback(&mut self, now: Instant, playing: bool, loading: bool) -> u64 {
        if !playing {
            self.0.get_or_insert(now);
        } else if !loading {
            self.0 = None;
        }
        self.0
            .map(|start| now.saturating_duration_since(start).as_millis() as u64)
            .unwrap_or(0)
    }

    fn interact(&mut self, now: Instant) {
        if self.0.is_some() {
            self.0 = Some(now);
        }
    }
}

#[tauri::command]
pub fn touch_mika(app: AppHandle, state: State<'_, Companion>) -> Result<()> {
    state.quiet.lock().unwrap().interact(Instant::now());
    app.emit("mika-activity", ()).map_err(|e| e.to_string())
}

pub struct Companion {
    quiet: Mutex<QuietClock>,
    options: tokio::sync::Mutex<Option<Options>>,
    ready: AtomicBool,
    position: Mutex<Option<[i32; 2]>>,
    file: PathBuf,
}
impl Companion {
    pub fn new(dir: &Path) -> Self {
        let file = dir.join("mika-position.json");
        let last = std::fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok());
        Self {
            quiet: Mutex::new(QuietClock(Some(Instant::now()))),
            options: Default::default(),
            ready: AtomicBool::new(false),
            position: Mutex::new(last),
            file,
        }
    }
    pub fn playback<'a>(&self, queue: &'a Queue) -> CompanionPlayback<'a> {
        let playing = queue.playing && queue.error.is_none();
        let quiet_ms = self
            .quiet
            .lock()
            .unwrap()
            .playback(Instant::now(), playing, queue.loading);
        CompanionPlayback {
            playing,
            quiet_ms,
            loading: queue.loading,
            current_track: queue.current().map(|song| CurrentTrack {
                id: &song.id,
                title: &song.title,
                artist: &song.artist,
                cover_art: &song.cover_art,
            }),
        }
    }
    pub fn save(&self) {
        if let Some(p) = *self.position.lock().unwrap() {
            if let Ok(bytes) = serde_json::to_vec(&p) {
                let _ = std::fs::write(&self.file, bytes);
            }
        }
    }
}

fn placement(saved: Option<[i32; 2]>, origin: [i32; 2], extent: [u32; 2], scale: f64) -> [i32; 2] {
    let mut xy = origin;
    for (i, size) in [WIDTH, HEIGHT].into_iter().enumerate() {
        let limit = origin[i] + (extent[i] as i32 - (size * scale).round() as i32).max(0);
        let inset = if i == 0 { 24. } else { 12. };
        xy[i] = saved
            .map(|p| p[i])
            .unwrap_or(limit - (inset * scale) as i32)
            .clamp(origin[i], limit);
    }
    xy
}
fn place(w: &WebviewWindow, state: &Companion) -> tauri::Result<()> {
    let mut saved = *state.position.lock().unwrap();
    let screens = w.available_monitors()?;
    let matching = saved.and_then(|[x, y]| {
        screens.iter().find(|m| {
            let p = m.position();
            (p.x..p.x + m.size().width as i32).contains(&x)
                && (p.y..p.y + m.size().height as i32).contains(&y)
        })
    });
    if matching.is_none() {
        saved = None;
    }
    if let Some(screen) = matching
        .cloned()
        .or(w.primary_monitor()?)
        .or_else(|| screens.first().cloned())
    {
        let area = screen.work_area();
        let [x, y] = placement(
            saved,
            [area.position.x, area.position.y],
            [area.size.width, area.size.height],
            screen.scale_factor(),
        );
        w.set_position(PhysicalPosition::new(x, y))?;
        *state.position.lock().unwrap() = Some([x, y]);
    }
    Ok(())
}

fn apply(w: &WebviewWindow, opts: &Options, state: &Companion) -> tauri::Result<()> {
    if !opts.companion {
        w.state::<Backend>()
            .spectrum
            .mika
            .enabled
            .store(false, Ordering::Relaxed);
        if w.is_visible()? {
            state.save();
            w.hide()?;
        }
    } else if !w.is_visible()? {
        place(w, state)?;
        w.show()?;
    }
    w.emit_to("mika", "mika-options", opts)
}

// Create the extra webview only on first use, off the UI thread on Windows.
// Serialize creation and the ready handshake so a quick toggle cannot reopen it.
#[tauri::command]
pub async fn configure_mika(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, Companion>,
    options: Options,
) -> Result<()> {
    if window.label() != "main" {
        return Err("Only Musika can configure Mika.".into());
    }
    let mut guard = state.options.lock().await;
    if let Some(w) = app.get_webview_window("mika") {
        if state.ready.load(Ordering::Relaxed) {
            apply(&w, &options, &state).map_err(|e| e.to_string())?;
        }
    } else if options.companion {
        state.ready.store(false, Ordering::Relaxed);
        WebviewWindowBuilder::new(&app, "mika", WebviewUrl::default())
            .title("Mika · Musika")
            .inner_size(WIDTH, HEIGHT)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .visible(false)
            .disable_drag_drop_handler()
            .build()
            .map_err(|e| e.to_string())?;
    }
    *guard = Some(options);
    Ok(())
}
#[tauri::command]
pub async fn mika_ready(window: WebviewWindow, state: State<'_, Companion>) -> Result<()> {
    if window.label() != "mika" {
        return Err("Unexpected window.".into());
    }
    let guard = state.options.lock().await;
    state.ready.store(true, Ordering::Relaxed);
    if let Some(options) = guard.as_ref() {
        apply(&window, options, &state).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn request_toggle(app: &AppHandle) {
    let _ = app.emit_to("main", "toggle-mika", ());
}
pub fn window_event(w: &Window, event: &WindowEvent) {
    let state = w.state::<Companion>();
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = w.emit_to("main", "hide-mika", ());
        }
        WindowEvent::Moved(p) if state.ready.load(Ordering::Relaxed) => {
            *state.position.lock().unwrap() = Some([p.x, p.y]);
        }
        _ => {}
    }
}
#[tauri::command]
pub fn open_musika(app: AppHandle) {
    crate::show(&app);
}

// Keep absolute screen coordinates native. Only send relative positions in a
// narrow neighborhood of the floating portrait. Nothing is recorded.
fn local_point(x: f64, y: f64, origin: [i32; 2], scale: f64) -> Option<[f64; 2]> {
    let x = (x - origin[0] as f64) / scale;
    let y = (y - origin[1] as f64) / scale;
    ((x - WIDTH / 2.).hypot(y - EYE_Y) < 286.).then_some([x, y])
}
#[tauri::command]
pub fn nearby_cursor(window: WebviewWindow) -> Option<[f64; 2]> {
    if window.label() != "mika" || !window.is_visible().ok()? {
        return None;
    }
    let p = window.cursor_position().ok()?;
    let origin = window.inner_position().ok()?;
    local_point(p.x, p.y, [origin.x, origin.y], window.scale_factor().ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence_is_shared_and_seeking_does_not_reset_it() {
        let start = Instant::now();
        let at = |s| start + std::time::Duration::from_secs(s);
        let mut clock = QuietClock(Some(start));
        assert_eq!(clock.playback(at(300), false, false), 300_000);
        assert_eq!(clock.playback(at(301), true, true), 301_000);
        clock.interact(at(302));
        assert_eq!(clock.playback(at(312), false, false), 10_000);
        assert_eq!(clock.playback(at(320), true, false), 0);
        assert_eq!(clock.playback(at(330), true, true), 0);
        assert_eq!(clock.playback(at(400), false, false), 0);
        assert_eq!(clock.playback(at(405), false, false), 5_000);
    }
    #[test]
    fn publishes_only_the_current_track_and_preserves_it_when_paused() {
        use crate::queue::Song;
        let companion = Companion::new(Path::new("."));
        let mut q = Queue::default();
        let sample = |q: &Queue| serde_json::to_value(companion.playback(q)).unwrap();
        assert!(sample(&q)["currentTrack"].is_null());
        let mut song = Song {
            id: "2".into(),
            title: "Low Tide".into(),
            artist: "Pale Coast".into(),
            cover_art: "cover".into(),
            ..Default::default()
        };
        q.songs.push(song.clone());
        q.history.push(song.clone());
        song.id = "3".into();
        q.songs.push(song);
        q.index = 1;
        let track = serde_json::json!({
            "id":"3", "title":"Low Tide", "artist":"Pale Coast", "coverArt":"cover"
        });
        let paused = sample(&q);
        assert_eq!(paused.as_object().unwrap().len(), 4);
        assert!(paused["quietMs"].is_number());
        assert_eq!(paused["currentTrack"], track);
        assert_eq!(paused["playing"], false);
        q.playing = true;
        q.loading = true;
        assert_eq!(sample(&q)["loading"], true);
        q.loading = false;
        assert_eq!(sample(&q)["playing"], true);
        q.error = Some("private stream details".into());
        assert_eq!(sample(&q)["playing"], false);
        assert_eq!(sample(&q)["currentTrack"], track);
        q.songs.clear();
        assert!(sample(&q)["currentTrack"].is_null());
    }
    #[test]
    fn fits_work_area_on_secondary_display() {
        // A saved bottom-right position from the smaller 224 × 266 portrait.
        assert_eq!(
            placement(Some([1696, 774]), [0, 0], [1920, 1040], 1.),
            [1672, 744]
        );
        assert_eq!(
            placement(Some([0, 0]), [-3840, 0], [3840, 2160], 2.),
            [-496, 0]
        );
        assert_eq!(
            placement(Some([-14, 994]), [-1920, -40], [1920, 1040], 1.5),
            [-372, 556]
        );
        assert_eq!(placement(None, [0, 0], [1920, 1040], 1.), [1648, 732]);
        assert_eq!(
            placement(Some([-1000, 150]), [-1920, 0], [1920, 1080], 2.),
            [-1000, 150]
        );
        assert_eq!(placement(None, [4, 3], [160, 200], 2.), [4, 3]);
    }
    #[test]
    fn proximity_uses_logical_coordinates_even_outside_the_window() {
        assert_eq!(
            local_point(-309., 261., [-300, 111], 1.5),
            Some([-6., 100.])
        );
        assert_eq!(local_point(331., 261., [-300, 111], 1.5), None);
    }
}
