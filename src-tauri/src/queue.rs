use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Song {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_id: String,
    pub duration: f64,
    pub cover_art: String,
    pub suffix: String,
    pub sampling_rate: u32,
    pub bit_rate: u32,
    pub starred: bool,
    pub track: u32,
    pub year: u32,
}
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Repeat {
    #[default]
    Off,
    All,
    One,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Queue {
    pub songs: Vec<Song>,
    pub index: usize,
    pub position: f64,
    pub volume: f32,
    pub repeat: Repeat,
    pub shuffle: bool,
    // Rank each queue entry separately, even if two entries have the same song ID.
    order: Vec<usize>,
    pub history: Vec<Song>,
    #[serde(skip)]
    pub playing: bool,
    #[serde(skip)]
    pub loading: bool,
    #[serde(skip)]
    pub format: String,
    #[serde(skip)]
    pub error: Option<String>,
}
impl Default for Queue {
    fn default() -> Self {
        Self {
            songs: vec![],
            index: 0,
            position: 0.,
            volume: 0.75,
            repeat: Repeat::Off,
            shuffle: false,
            order: vec![],
            history: vec![],
            playing: false,
            loading: false,
            format: String::new(),
            error: None,
        }
    }
}
#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Replace { songs: Vec<Song>, index: usize },
    PlayPlaylist { songs: Vec<Song>, shuffle: bool },
    Add { songs: Vec<Song>, next: bool },
    Select { index: usize },
    Remove { index: usize },
    Move { from: usize, to: usize },
    Clear,
    Toggle,
    Play,
    Pause,
    Next,
    Previous,
    Stop,
    Seek { value: f64 },
    Skip { value: f64 },
    Volume { value: f32 },
    Shuffle,
    SetShuffle { value: bool },
    Repeat,
    ClearHistory,
}
#[derive(PartialEq, Debug)]
pub enum Effect {
    Keep,
    Reload,
    Stop,
}
impl Queue {
    fn mix(&mut self, keep: usize) {
        if self.order.len() != self.songs.len() {
            self.order = (0..self.songs.len()).collect();
        }
        let mut entries: Vec<_> = self
            .order
            .drain(keep..)
            .zip(self.songs.drain(keep..))
            .collect();
        entries.shuffle(&mut rand::rng());
        for (rank, song) in entries {
            self.order.push(rank);
            self.songs.push(song)
        }
    }
    fn restore_order(&mut self) {
        if self.order.len() != self.songs.len() || self.order.is_empty() {
            return;
        }
        let active = self.index;
        let mut entries: Vec<_> = self
            .order
            .drain(..)
            .zip(self.songs.drain(..))
            .enumerate()
            .collect();
        entries.sort_by_key(|(_, (rank, _))| *rank);
        for (old, (_, song)) in entries {
            if old == active {
                self.index = self.songs.len()
            }
            self.songs.push(song)
        }
    }
    pub fn current(&self) -> Option<&Song> {
        self.songs.get(self.index)
    }
    pub fn load(path: &Path) -> Self {
        let mut q: Self = fs::read(path)
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        q.index = q.index.min(q.songs.len().saturating_sub(1));
        q.volume = q.volume.clamp(0., 1.);
        q.position = q.clamp_time(q.position);
        q
    }
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let tmp = path.with_extension("part");
        fs::write(&tmp, serde_json::to_vec(self)?)?;
        fs::rename(tmp, path)
    }
    fn clamp_time(&self, t: f64) -> f64 {
        let d = self.current().map(|s| s.duration).unwrap_or(0.);
        t.clamp(0., if d > 0. { (d - 0.05).max(0.) } else { 86400. })
    }
    fn jump(&mut self, index: usize, play: bool) -> Effect {
        self.index = index;
        self.position = 0.;
        self.error = None;
        self.format.clear();
        self.playing = play && self.current().is_some();
        if self.playing {
            Effect::Reload
        } else {
            Effect::Stop
        }
    }
    pub fn advance(&mut self, automatic: bool) -> Effect {
        if self.current().is_none() {
            return Effect::Stop;
        }
        if automatic && self.repeat == Repeat::One {
            return self.jump(self.index, true);
        }
        if self.index + 1 < self.songs.len() {
            self.jump(self.index + 1, true)
        } else if self.repeat == Repeat::All {
            if self.shuffle {
                self.mix(0)
            }
            self.jump(0, true)
        } else {
            self.jump(0, false)
        }
    }
    pub fn remember(&mut self) {
        if let Some(song) = self.current().cloned() {
            self.history.retain(|s| s.id != song.id);
            self.history.insert(0, song);
            self.history.truncate(100);
        }
    }
    pub fn star(&mut self, id: &str, on: bool) {
        for song in self.songs.iter_mut().chain(&mut self.history) {
            if song.id == id {
                song.starred = on
            }
        }
    }
    pub fn apply(&mut self, action: Action) -> Effect {
        use Action::*;
        let n = self.songs.len();
        match action {
            PlayPlaylist { songs, shuffle } if !songs.is_empty() => {
                self.shuffle = shuffle;
                let index = if shuffle {
                    rand::random_range(0..songs.len())
                } else {
                    0
                };
                return self.apply(Replace { songs, index });
            }
            Replace { songs, index } if index < songs.len() => {
                self.songs = songs;
                self.order.clear();
                if self.shuffle {
                    self.order = (0..self.songs.len()).collect();
                    self.songs.swap(index, 0);
                    self.order.swap(index, 0);
                    self.mix(1)
                }
                return self.jump(if self.shuffle { 0 } else { index }, true);
            }
            Add { songs, next } => {
                self.order.clear();
                let i = if next { (self.index + 1).min(n) } else { n };
                self.songs.splice(i..i, songs);
            }
            Move { from, to } if from < n && to < n => {
                self.order.clear();
                let song = self.songs.remove(from);
                self.songs.insert(to, song);
                if self.index == from {
                    self.index = to
                } else if from < self.index && to >= self.index {
                    self.index -= 1
                } else if from > self.index && to <= self.index {
                    self.index += 1
                }
            }
            Remove { index } if index < n => {
                if self.order.len() == n {
                    self.order.remove(index);
                }
                self.songs.remove(index);
                if index == self.index {
                    return self.jump(
                        index.min(self.songs.len().saturating_sub(1)),
                        self.playing && index < self.songs.len(),
                    );
                }
                if index < self.index {
                    self.index -= 1
                }
            }
            Clear => {
                self.songs.clear();
                self.order.clear();
                return self.jump(0, false);
            }
            ClearHistory => self.history.clear(),
            Select { index } if index < n => return self.jump(index, true),
            Toggle => self.playing = !self.playing && n > 0,
            Play => self.playing = n > 0,
            Pause => self.playing = false,
            Stop => return self.jump(self.index, false),
            Next => return self.advance(false),
            Previous if n > 0 => {
                return self.jump(
                    if self.position > 3. {
                        self.index
                    } else {
                        self.index.saturating_sub(1)
                    },
                    true,
                )
            }
            Skip { value } => {
                return self.apply(Seek {
                    value: self.position + value,
                })
            }
            Seek { value } if n > 0 => {
                self.position = self.clamp_time(value);
                return if self.playing {
                    Effect::Reload
                } else {
                    Effect::Stop
                };
            }
            Volume { value } => self.volume = value.clamp(0., 1.),
            Shuffle => {
                return self.apply(SetShuffle {
                    value: !self.shuffle,
                })
            }
            SetShuffle { value } => {
                if value && !self.shuffle && n > 0 {
                    self.mix(self.index + 1)
                } else if !value && self.shuffle {
                    self.restore_order()
                }
                self.shuffle = value;
            }
            Repeat => {
                self.repeat = match self.repeat {
                    crate::queue::Repeat::Off => crate::queue::Repeat::All,
                    crate::queue::Repeat::All => crate::queue::Repeat::One,
                    crate::queue::Repeat::One => crate::queue::Repeat::Off,
                }
            }
            _ => (),
        }
        Effect::Keep
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Queue {
        let mut q = Queue::default();
        q.apply(Action::Replace {
            songs: (0..4)
                .map(|i| Song {
                    id: i.to_string(),
                    duration: 120.,
                    ..Default::default()
                })
                .collect(),
            index: 1,
        });
        q
    }
    #[test]
    fn playlist_play_and_shuffle_are_explicit_and_reversible() {
        let mut q = sample();
        let songs = q.songs.clone();
        q.apply(Action::PlayPlaylist {
            songs: songs.clone(),
            shuffle: true,
        });
        assert!(q.playing && q.shuffle);
        q.apply(Action::SetShuffle { value: false });
        assert_eq!(q.songs, songs);
        q.apply(Action::PlayPlaylist {
            songs: songs.clone(),
            shuffle: false,
        });
        assert!(q.playing && !q.shuffle);
        assert_eq!(q.index, 0);
        assert_eq!(q.songs, songs);
    }
    #[test]
    fn shuffle_restores_order_and_selection() {
        let mut q = sample();
        let original = q.songs.clone();
        q.shuffle = true;
        q.apply(Action::Replace {
            songs: original.clone(),
            index: 2,
        });
        assert_eq!(q.current().unwrap().id, "2");
        q.apply(Action::Shuffle);
        assert_eq!(q.songs, original);
        assert_eq!(q.index, 2);
    }
    #[test]
    fn moves_preserve_current() {
        for from in 0..4 {
            for to in 0..4 {
                let mut q = sample();
                q.apply(Action::Move { from, to });
                assert_eq!(q.current().unwrap().id, "1")
            }
        }
        let mut q = sample();
        q.apply(Action::Remove { index: 0 });
        assert_eq!(q.index, 0);
        q.apply(Action::Remove { index: 0 });
        assert_eq!(q.current().unwrap().id, "2");
        q.apply(Action::Clear);
        assert!(!q.playing)
    }
    #[test]
    fn transport() {
        let mut q = sample();
        q.apply(Action::Seek { value: 999. });
        assert!(q.position < 120.);
        q.apply(Action::Previous);
        assert_eq!(q.index, 1);
        q.repeat = Repeat::One;
        q.advance(true);
        assert_eq!(q.index, 1);
        q.advance(false);
        assert_eq!(q.index, 2);
        q.apply(Action::Select { index: 3 });
        assert_eq!(q.advance(false), Effect::Stop);
        q.repeat = Repeat::All;
        q.apply(Action::Select { index: 3 });
        q.advance(true);
        assert_eq!(q.index, 0);
        assert!(q.playing);
    }
    #[test]
    fn restores_paused() {
        let mut q = sample();
        q.position = 42.;
        q.remember();
        q.remember();
        q.star("1", true);
        let path = std::env::temp_dir().join(format!("musika-test-{}.json", rand::random::<u64>()));
        q.save(&path).unwrap();
        let r = Queue::load(&path);
        let _ = fs::remove_file(path);
        assert_eq!(r.position, 42.);
        assert_eq!(r.history.len(), 1);
        assert!(!r.playing);
        assert!(r.current().unwrap().starred)
    }
}
