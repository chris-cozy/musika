use crate::{
    api::{Result, Session},
    audio::{self, Prepared, Spectrum},
    publish_media,
    queue::{Action, Effect, Queue},
};
use serde_json::json;
use std::{
    path::PathBuf,
    sync::mpsc::{self, Receiver, Sender},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

pub enum Message {
    Session(Option<Session>),
    Action(Action),
    Favorite(String, bool, String),
    Ready(u64, Result<Box<Prepared>>),
    Flush(Sender<()>),
    Snapshot,
}
struct Engine {
    app: AppHandle,
    tx: Sender<Message>,
    viz: Spectrum,
    session: Option<Session>,
    output: Option<rodio::MixerDeviceSink>,
    player: Option<rodio::Player>,
    pending: Option<tauri::async_runtime::JoinHandle<()>>,
    generation: u64,
    offset: f64,
    dir: PathBuf,
    q: Queue,
}
impl Engine {
    fn save(&self) {
        if let Some(s) = &self.session {
            if self
                .q
                .save(&self.dir.join(format!("queue-{}.json", s.profile)))
                .is_err()
            {
                let _ = self
                    .app
                    .emit("warning", "Could not save your playback position.");
            }
        }
    }
    fn drop_audio(&mut self) {
        self.generation += 1;
        self.q.loading = false;
        if let Some(task) = self.pending.take() {
            task.abort()
        }
        if let Some(p) = self.player.take() {
            p.stop()
        }
    }
    fn load(&mut self) {
        self.drop_audio();
        let (Some(s), Some(song)) = (self.session.clone(), self.q.current().cloned()) else {
            self.q.playing = false;
            return;
        };
        let tx = self.tx.clone();
        let id = self.generation;
        let pos = self.q.position;
        self.q.loading = true;
        self.q.error = None;
        self.pending = Some(tauri::async_runtime::spawn(async move {
            let r = tokio::time::timeout(Duration::from_secs(40), audio::prepare(&s, &song, pos))
                .await
                .unwrap_or_else(|_| Err("Stream timed out. Press play to retry.".into()))
                .map(Box::new);
            let _ = tx.send(Message::Ready(id, r));
        }));
    }
    fn start(&mut self, audio: Box<Prepared>) -> Result<()> {
        if self.output.is_none() {
            self.output = Some(
                rodio::DeviceSinkBuilder::open_default_sink()
                    .map_err(|_| "No audio output found. Connect a device and retry.")?,
            )
        }
        let p = rodio::Player::connect_new(self.output.as_ref().unwrap().mixer());
        p.set_volume(self.q.volume);
        if !self.q.playing {
            p.pause()
        }
        self.offset = audio.start;
        self.q.position = audio.start;
        self.q.format = audio.format;
        p.append(self.viz.tap(audio.decoder));
        self.player = Some(p);
        if self.q.playing {
            self.q.remember()
        }
        Ok(())
    }
    fn sync(&mut self, effect: Effect) {
        match effect {
            Effect::Reload => self.load(),
            Effect::Stop => self.drop_audio(),
            Effect::Keep => {
                if let Some(p) = &self.player {
                    p.set_volume(self.q.volume);
                    if self.q.playing {
                        if p.is_paused() {
                            self.q.remember()
                        }
                        p.play()
                    } else {
                        p.pause()
                    }
                } else if self.q.playing && !self.q.loading {
                    self.load()
                }
            }
        }
    }
    fn publish(&self) {
        let playing = self.q.playing && self.q.error.is_none();
        let quiet_ms = self
            .app
            .state::<crate::mika::Companion>()
            .quiet_ms(playing, self.q.loading);
        let _ = self.app.emit_to(
            "main",
            "playback",
            json!({
                "queue": self.q, "playing": self.q.playing, "loading": self.q.loading,
                "format": self.q.format, "error": self.q.error, "quietMs": quiet_ms
            }),
        );
        // The floating portrait needs neither the queue nor the user's library.
        let _ = self.app.emit_to(
            "mika",
            "mika-playback",
            json!({
                "playing": playing, "quietMs": quiet_ms,
                "loading": self.q.loading,
            }),
        );
        publish_media(&self.app, &self.q);
    }
    fn tick(&mut self) {
        if let Some(p) = &self.player {
            if !self.q.playing {
                return;
            }
            let pos = self.offset + p.get_pos().as_secs_f64();
            if p.empty() {
                let duration = self.q.current().map_or(0., |s| s.duration);
                if duration > 4. && self.q.position + 3. < duration && pos + 3. < duration {
                    self.q.error = Some("Stream ended early. Press play to reconnect.".into());
                    self.q.playing = false;
                    self.drop_audio()
                } else {
                    let e = self.q.advance(true);
                    self.sync(e)
                }
                self.publish();
                self.save();
            } else {
                self.q.position = pos;
                let _ = self.app.emit("progress", pos);
            }
        }
    }
    fn run(mut self, rx: Receiver<Message>) {
        let mut last = Instant::now();
        let mut save = Instant::now();
        let mut dirty = false;
        loop {
            let mut changed = true;
            match rx.recv_timeout(Duration::from_millis(125)) {
                Ok(Message::Session(s)) => {
                    self.save();
                    self.drop_audio();
                    self.session = s;
                    self.q = self
                        .session
                        .as_ref()
                        .map(|s| Queue::load(&self.dir.join(format!("queue-{}.json", s.profile))))
                        .unwrap_or_default();
                    if self.session.is_none() {
                        self.output = None;
                    }
                }
                Ok(Message::Action(a)) => {
                    let effect = self.q.apply(a);
                    self.sync(effect);
                }
                Ok(Message::Favorite(id, on, profile)) => {
                    if self.session.as_ref().is_some_and(|s| s.profile == profile) {
                        self.q.star(&id, on)
                    }
                }
                Ok(Message::Ready(id, result)) if id == self.generation => {
                    self.pending = None;
                    self.q.loading = false;
                    if let Err(e) = result.and_then(|r| self.start(r)) {
                        self.q.playing = false;
                        self.q.error = Some(e)
                    }
                }
                Ok(Message::Flush(done)) => {
                    self.save();
                    self.drop_audio();
                    let _ = done.send(());
                    break;
                }
                Ok(Message::Snapshot) => (),
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                _ => changed = false,
            }
            if changed {
                self.publish();
                dirty = true;
            }
            if last.elapsed() >= Duration::from_millis(220) {
                self.tick();
                last = Instant::now()
            }
            if (dirty && save.elapsed() > Duration::from_millis(800))
                || (self.q.playing && save.elapsed() > Duration::from_secs(6))
            {
                self.save();
                dirty = false;
                save = Instant::now()
            }
        }
    }
}
pub fn launch(
    app: AppHandle,
    dir: PathBuf,
    tx: Sender<Message>,
    rx: Receiver<Message>,
    viz: Spectrum,
) {
    std::thread::spawn(move || {
        Engine {
            app,
            dir,
            tx,
            viz,
            session: None,
            output: None,
            player: None,
            pending: None,
            generation: 0,
            offset: 0.,
            q: Queue::default(),
        }
        .run(rx)
    });
}
