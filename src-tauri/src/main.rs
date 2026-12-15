#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod api;
mod audio;
mod catalog;
mod lyrics;
mod mika;
mod player;
mod playlists;
mod queue;
mod rhythm;
use api::{Result, Session};
use player::Message;
use queue::{Action, Queue};
use souvlaki::{
    MediaControlEvent as Event, MediaControls, MediaMetadata, MediaPlayback, MediaPosition,
    PlatformConfig, SeekDirection,
};
use std::{
    cell::RefCell,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, RwLock,
    },
    time::Duration,
};
use tauri::{
    ipc::Channel,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State,
};

struct Backend {
    service: String,
    tx: mpsc::Sender<Message>,
    connecting: tokio::sync::Mutex<()>,
    session: RwLock<Option<Session>>,
    spectrum: audio::Spectrum,
    background: AtomicBool,
}
impl Backend {
    fn current(&self) -> Result<Session> {
        self.session
            .read()
            .unwrap()
            .clone()
            .ok_or("Connect to Navidrome first.".into())
    }
    fn send(&self, message: Message) -> Result<()> {
        self.tx.send(message).map_err(|_| "Player stopped.".into())
    }
}
#[tauri::command]
fn control(window: tauri::WebviewWindow, state: State<'_, Backend>, action: Action) -> Result<()> {
    if window.label() == "mika"
        && !matches!(action, Action::Previous | Action::Toggle | Action::Next)
    {
        return Err("Unsupported companion control.".into());
    }
    state.current()?;
    state.send(Message::Action(action))
}
#[tauri::command]
fn subscribe(
    window: tauri::WebviewWindow,
    state: State<'_, Backend>,
    channel: Channel<audio::SpectrumFrame>,
) -> Result<()> {
    let listener = if window.label() == "mika" {
        &state.spectrum.mika
    } else {
        &state.spectrum.main
    };
    *listener.channel.lock().unwrap() = Some(channel);
    state.send(Message::Snapshot)
}
#[tauri::command]
fn preferences(
    window: tauri::WebviewWindow,
    state: State<'_, Backend>,
    background: bool,
    spectrum: bool,
    motion: bool,
) {
    let listener = if window.label() == "mika" {
        &state.spectrum.mika
    } else {
        state.background.store(background, Ordering::Relaxed);
        &state.spectrum.main
    };
    listener.motion.store(motion, Ordering::Relaxed);
    listener.enabled.store(spectrum, Ordering::Relaxed);
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = w.emit_to("main", "window-visible", true);
    }
}
thread_local! {static MEDIA:RefCell<Option<MediaControls>>=const{RefCell::new(None)};}
fn install_media(app: &AppHandle) -> std::result::Result<(), souvlaki::Error> {
    #[cfg(target_os = "windows")]
    let hwnd = Some(app.get_webview_window("main").unwrap().hwnd().unwrap().0);
    #[cfg(not(target_os = "windows"))]
    let hwnd = None;
    let mut m = MediaControls::new(PlatformConfig {
        display_name: "Musika",
        dbus_name: "musika",
        hwnd,
    })?;
    let tx = app.state::<Backend>().tx.clone();
    m.attach(move |e| {
        let a = match e {
            Event::Play => Action::Play,
            Event::Pause => Action::Pause,
            Event::Toggle => Action::Toggle,
            Event::Next => Action::Next,
            Event::Previous => Action::Previous,
            Event::Stop => Action::Stop,
            Event::SetPosition(MediaPosition(t)) => Action::Seek {
                value: t.as_secs_f64(),
            },
            Event::SetVolume(v) => Action::Volume { value: v as f32 },
            Event::SetShuffle(value) => Action::SetShuffle { value },
            Event::Seek(d) => Action::Skip {
                value: if d == SeekDirection::Forward { 5. } else { -5. },
            },
            Event::SeekBy(d, t) => Action::Skip {
                value: t.as_secs_f64() * if d == SeekDirection::Forward { 1. } else { -1. },
            },
            _ => return,
        };
        let _ = tx.send(Message::Action(a));
    })?;
    MEDIA.with(|slot| *slot.borrow_mut() = Some(m));
    Ok(())
}
fn publish_media(app: &AppHandle, q: &Queue) {
    let song = q.current().cloned();
    let progress = Some(MediaPosition(Duration::from_secs_f64(q.position)));
    let mode = if song.is_none() {
        MediaPlayback::Stopped
    } else if q.playing {
        MediaPlayback::Playing { progress }
    } else {
        MediaPlayback::Paused { progress }
    };
    #[cfg(target_os = "macos")]
    let shuffle = q.shuffle;
    let _ = app.run_on_main_thread(move || {
        MEDIA.with(|cell| {
            if let Some(m) = cell.borrow_mut().as_mut() {
                if let Some(s) = song {
                    let _ = m.set_metadata(MediaMetadata {
                        title: Some(&s.title),
                        artist: Some(&s.artist),
                        album: Some(&s.album),
                        cover_url: None,
                        duration: Duration::try_from_secs_f64(s.duration).ok(),
                    });
                }
                let _ = m.set_playback(mode);
                #[cfg(target_os = "macos")]
                let _ = m.set_shuffle(Some(shuffle));
            }
        })
    });
}
fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .invoke_handler(tauri::generate_handler![
            api::connect,
            api::disconnect,
            api::library,
            catalog::wishlist,
            catalog::search_catalog,
            catalog::artwork::catalog_artwork,
            catalog::cancel_catalog,
            catalog::check_library,
            catalog::open_musicbrainz,
            playlists::mutate_playlist,
            lyrics::lyrics,
            api::artwork,
            control,
            subscribe,
            mika::configure_mika,
            mika::mika_ready,
            mika::touch_mika,
            mika::mika_state,
            mika::nearby_cursor,
            mika::open_musika,
            preferences
        ])
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(mika::Companion::new(&dir));
            app.manage(catalog::Service::new(&app.config().identifier)?);
            let (tx, rx) = mpsc::channel();
            let spectrum = audio::Spectrum::new();
            app.manage(Backend {
                service: app.config().identifier.clone(),
                tx: tx.clone(),
                connecting: Default::default(),
                session: Default::default(),
                spectrum: spectrum.clone(),
                background: AtomicBool::new(true),
            });
            let menu = Menu::new(app)?;
            for (id, title) in [
                ("show", "Show Musika"),
                ("mika", "Show / hide Mika"),
                ("prev", "Previous"),
                ("toggle", "Play / Pause"),
                ("next", "Next"),
                ("quit", "Quit Musika"),
            ] {
                menu.append(&MenuItem::with_id(app, id, title, true, None::<&str>)?)?;
            }
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Musika")
                .menu(&menu)
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(|app, e| {
                    let a = match e.id().as_ref() {
                        "show" => return show(app),
                        "mika" => return mika::request_toggle(app),
                        "quit" => return app.exit(0),
                        "prev" => Action::Previous,
                        "next" => Action::Next,
                        "toggle" => Action::Toggle,
                        _ => return,
                    };
                    let _ = app.state::<Backend>().send(Message::Action(a));
                })
                .on_tray_icon_event(|tray, e| {
                    if cfg!(windows)
                        && matches!(
                            e,
                            TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            }
                        )
                    {
                        show(tray.app_handle())
                    }
                })
                .build(app)?;
            if let Err(err) = install_media(app.handle()) {
                eprintln!("Media controls unavailable: {err}")
            }
            player::launch(app.handle().clone(), dir, tx, rx, spectrum);
            Ok(())
        })
        .on_window_event(|w, event| {
            if w.label() == "mika" {
                mika::window_event(w, event);
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if w.state::<Backend>().background.load(Ordering::Relaxed) {
                    api.prevent_close();
                    if w.hide().is_ok() {
                        // WebView2 can keep reporting document.visible after a tray close.
                        w.state::<Backend>()
                            .spectrum
                            .main
                            .enabled
                            .store(false, Ordering::Relaxed);
                        let _ = w.emit_to("main", "window-visible", false);
                    }
                } else {
                    w.app_handle().exit(0)
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Could not initialize Musika");
    app.run(|app, event| match event {
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show(app),
        tauri::RunEvent::Exit => {
            app.state::<mika::Companion>().save();
            let (tx, rx) = mpsc::channel();
            let _ = app.state::<Backend>().send(Message::Flush(tx));
            let _ = rx.recv_timeout(Duration::from_secs(2));
            MEDIA.with(|slot| *slot.borrow_mut() = None);
        }
        _ => (),
    })
}
