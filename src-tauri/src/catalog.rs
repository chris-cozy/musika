//! Main-window discovery and per-account wishes. Catalog IDs are never playback IDs.
pub mod artwork;
mod matching;
mod musicbrainz;

use crate::{api::Result, Backend, Session};
pub use musicbrainz::Service;
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Mutex};
use tauri::{Manager, State, WebviewWindow};
use tokio::sync::watch;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Song,
    Album,
    Artist,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    id: String,
    title: String,
    artist: String,
    duration: f64,
    disc: u64,
    number: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    kind: Kind,
    id: String,
    title: String,
    #[serde(default)]
    artist: String,
    #[serde(default)]
    date: String,
    #[serde(default)]
    album: String,
    // Recording IDs have no artwork of their own. Old saved songs lack this pair.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cover: Option<artwork::ReleaseArt>,
    #[serde(default)]
    duration: f64,
    #[serde(default)]
    note: String,
    // A group search result has no group_id. An edition has both IDs.
    #[serde(default)]
    group_id: String,
    #[serde(default)]
    tracks: Vec<Track>,
}

fn mbid(id: &str) -> Result<String> {
    uuid::Uuid::parse_str(id)
        .map(|v| v.to_string())
        .map_err(|_| "Invalid MusicBrainz ID.".into())
}

#[derive(Clone, Deserialize, Serialize)]
struct Wish {
    entry: Entry,
    added: u64,
}

#[derive(Clone, Default, Deserialize, Serialize)]
struct Book {
    enabled: bool,
    wishes: Vec<Wish>,
}

#[derive(Serialize)]
pub struct Snapshot {
    token: String,
    #[serde(flatten)]
    book: Book,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Edit {
    Enable { enabled: bool },
    Add { entry: Box<Entry>, added: u64 },
    Remove { ids: Vec<String> },
}

impl Book {
    fn read(path: &Path) -> Result<Self> {
        match fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| "Could not read your wishlist. The file has been preserved.".into()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(_) => Err("Could not load your wishlist.".into()),
        }
    }

    fn edit(&mut self, change: Edit) -> Result<()> {
        match change {
            Edit::Enable { enabled } => self.enabled = enabled,
            Edit::Remove { ids } => self.wishes.retain(|w| !ids.contains(&w.entry.id)),
            Edit::Add { entry, added } => {
                mbid(&entry.id)?;
                if entry.kind == Kind::Artist
                    || entry.title.trim().is_empty()
                    || (entry.kind == Kind::Album
                        && (entry.tracks.is_empty() || mbid(&entry.group_id).is_err()))
                {
                    return Err("Select a song or an album with a complete tracklist.".into());
                }
                if !self.wishes.iter().any(|w| w.entry.id == entry.id) {
                    self.wishes.insert(
                        0,
                        Wish {
                            entry: *entry,
                            added,
                        },
                    );
                }
            }
        }
        Ok(())
    }

    fn write(&self, path: &Path) -> Result<()> {
        let tmp = path.with_extension("part");
        let bytes = serde_json::to_vec(self).map_err(|_| "Could not encode your wishlist.")?;
        fs::write(&tmp, bytes)
            .and_then(|_| fs::rename(tmp, path))
            .map_err(|_| "Could not save your wishlist. Please retry.".into())
    }
}

// Every login has its own nonce, even if the user signs back into the same profile.
pub struct Profile {
    token: String,
    book: Mutex<Option<Book>>,
    // Highest cancelled search generation. MAX also closes this session.
    cancel: watch::Sender<u64>,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            token: format!("{:032x}", rand::random::<u128>()),
            book: Mutex::new(None),
            cancel: watch::channel(0).0,
        }
    }
}

impl Profile {
    pub fn stop(&self) {
        self.cancel.send_replace(u64::MAX);
    }

    fn enabled(&self) -> bool {
        self.book
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|b| b.enabled)
    }
}

fn main_only(window: &WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("Open Musika to use discovery.".into());
    }
    Ok(())
}

fn current(window: &WebviewWindow, state: &Backend, token: &str) -> Result<Session> {
    main_only(window)?;
    let session = state.current()?;
    if session.discovery.token != token {
        return Err("Account changed.".into());
    }
    Ok(session)
}

#[tauri::command]
pub async fn wishlist(
    window: WebviewWindow,
    state: State<'_, Backend>,
    token: Option<String>,
    edit: Option<Edit>,
) -> Result<Snapshot> {
    main_only(&window)?;
    let _guard = state.connecting.lock().await;
    let s = if edit.is_some() {
        current(&window, &state, token.as_deref().unwrap_or_default())?
    } else {
        state.current()?
    };
    let path = window
        .path()
        .app_local_data_dir()
        .map_err(|_| "Storage unavailable.")?
        .join(format!("wishlist-{}.json", s.profile));
    let profile = &s.discovery;
    let mut saved = profile.book.lock().unwrap();
    let mut book = match saved.as_ref() {
        Some(book) => book.clone(),
        None => Book::read(&path)?,
    };
    if let Some(edit) = edit {
        book.edit(edit)?;
        book.write(&path)?;
    }
    *saved = Some(book.clone());
    drop(saved);
    if !book.enabled {
        profile.cancel.send_modify(|_| {});
    }
    Ok(Snapshot {
        token: profile.token.clone(),
        book,
    })
}

#[tauri::command]
pub async fn search_catalog(
    window: WebviewWindow,
    state: State<'_, Backend>,
    service: State<'_, Service>,
    token: String,
    generation: u64,
    request: musicbrainz::Request,
) -> Result<musicbrainz::Page> {
    let s = current(&window, &state, &token)?;
    let p = &s.discovery;
    let mut stop = p.cancel.subscribe();
    if generation <= *stop.borrow() || !p.enabled() {
        return Err("MusicBrainz search is off or expired.".into());
    }
    tokio::select! {
        biased;
        _ = stop.wait_for(|v| *v >= generation || !p.enabled()) => Err("Search cancelled.".into()),
        result = service.load(request) => result,
    }
}

#[tauri::command]
pub fn cancel_catalog(
    window: WebviewWindow,
    state: State<'_, Backend>,
    token: String,
    generation: u64,
) -> Result<()> {
    let s = current(&window, &state, &token)?;
    s.discovery.cancel.send_if_modified(|v| {
        if *v >= generation {
            return false;
        }
        *v = generation;
        true
    });
    Ok(())
}

#[tauri::command]
pub async fn check_library(
    window: WebviewWindow,
    state: State<'_, Backend>,
    token: String,
    generation: u64,
    entry: Entry,
) -> Result<matching::Check> {
    let s = current(&window, &state, &token)?;
    let mut stop = s.discovery.cancel.subscribe();
    tokio::select! {
        biased;
        _ = stop.wait_for(|v| *v >= generation) => Err("Library check cancelled.".into()),
        result = matching::check(&s, &entry) => result,
    }
}

#[tauri::command]
pub fn open_musicbrainz(window: WebviewWindow, kind: Kind, id: String) -> Result<()> {
    main_only(&window)?;
    let entity = match kind {
        Kind::Song => "recording",
        Kind::Album => "release",
        Kind::Artist => "artist",
    };
    let url = format!("https://musicbrainz.org/{entity}/{}", mbid(&id)?);
    tauri_plugin_opener::open_url(url, None::<&str>)
        .map_err(|_| "Could not open MusicBrainz.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn preferences_start_private_and_wishes_survive_restart() {
        let path =
            std::env::temp_dir().join(format!("musika-wishes-{}.json", rand::random::<u128>()));
        let mut book = Book::read(&path).unwrap();
        assert!(!book.enabled);
        let id = "00000000-0000-4000-8000-000000000001";
        let entry: Entry = serde_json::from_value(
            json!({"kind":"song","id":id,"title":"Afterglow","artist":"Pale Coast"}),
        )
        .unwrap();
        for added in [10, 20] {
            book.edit(Edit::Add {
                entry: Box::new(entry.clone()),
                added,
            })
            .unwrap();
        }
        book.edit(Edit::Enable { enabled: true }).unwrap();
        book.write(&path).unwrap();
        let mut book = Book::read(&path).unwrap();
        assert!(book.enabled);
        assert_eq!(book.wishes.len(), 1);
        assert_eq!(book.wishes[0].added, 10);
        book.edit(Edit::Remove {
            ids: vec![id.to_owned()],
        })
        .unwrap();
        book.write(&path).unwrap();
        assert!(Book::read(&path).unwrap().wishes.is_empty());
        fs::write(&path, "invalid").unwrap();
        assert!(Book::read(&path).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "invalid");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn only_valid_musicbrainz_ids_and_complete_albums_can_be_saved() {
        assert!(mbid("https://example.test/").is_err());
        let entry: Entry = serde_json::from_value(
            json!({"kind":"album","id":"00000000-0000-4000-8000-000000000001","title":"Partial"}),
        )
        .unwrap();
        assert!(Book::default()
            .edit(Edit::Add {
                entry: Box::new(entry),
                added: 0
            })
            .is_err());
    }
}
