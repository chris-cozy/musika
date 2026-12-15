//! Public front-cover thumbnails. No Navidrome client, login, or user-supplied URLs.
use super::{current, mbid, Result, Service};
use crate::Backend;
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, StatusCode, Url};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
    time::{Duration, SystemTime},
};
use tauri::{Manager, State, WebviewWindow};
use tokio::{sync::Semaphore, time::timeout};

const MAX_IMAGE: usize = 2 * 1024 * 1024;
const CACHE_BUDGET: u64 = 64 * 1024 * 1024;
const MISSING_TTL: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ReleaseArt {
    pub(super) release: Option<String>,
    pub(super) group: Option<String>,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Source {
    Release,
    ReleaseGroup,
    Recording,
}
impl Source {
    fn name(self) -> &'static str {
        match self {
            Self::Release => "release",
            Self::ReleaseGroup => "release-group",
            Self::Recording => "recording",
        }
    }
}

pub struct Archive {
    client: Client,
    origin: String,
    slots: Semaphore,
    writes: AtomicUsize,
}

impl Archive {
    pub(super) fn new(client: Client, catalog_origin: &str) -> Self {
        let origin = if catalog_origin.starts_with("http://127.0.0.1:") {
            catalog_origin.to_owned()
        } else {
            "https://coverartarchive.org".to_owned()
        };
        Self {
            client,
            origin,
            slots: Semaphore::new(3),
            writes: AtomicUsize::new(0),
        }
    }

    fn allowed(&self, url: &Url) -> bool {
        if !url.username().is_empty() || url.password().is_some() {
            return false;
        }
        if self.origin.starts_with("http://127.0.0.1:") {
            return url.origin().ascii_serialization() == self.origin;
        }
        url.scheme() == "https"
            && url.port().is_none()
            && url.host_str().is_some_and(|host| {
                host == "coverartarchive.org"
                    || host == "archive.org"
                    || host.ends_with(".archive.org")
            })
    }

    // Only a confirmed 404 is a cacheable miss. Timeouts, malformed images and
    // throttling must not prevent a later attempt.
    async fn download(&self, source: Source, id: &str, size: u16) -> Option<Vec<u8>> {
        let mut url = Url::parse(&format!(
            "{}/{}/{id}/front-{size}",
            self.origin,
            source.name()
        ))
        .ok()?;
        for _ in 0..5 {
            if !self.allowed(&url) {
                return None;
            }
            let mut response = self.client.get(url.clone()).send().await.ok()?;
            if response.status().is_redirection() {
                let location = response
                    .headers()
                    .get(reqwest::header::LOCATION)?
                    .to_str()
                    .ok()?;
                url = url.join(location).ok()?;
                continue;
            }
            if response.status() == StatusCode::NOT_FOUND {
                return Some(vec![]);
            }
            if response.status() != StatusCode::OK
                || response.content_length().unwrap_or(0) > MAX_IMAGE as u64
            {
                return None;
            }
            let mime = response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)?
                .to_str()
                .ok()?
                .split(';')
                .next()?
                .trim()
                .to_ascii_lowercase();
            let mut data = vec![];
            while let Some(chunk) = response.chunk().await.ok()? {
                if data.len() + chunk.len() > MAX_IMAGE {
                    return None;
                }
                data.extend_from_slice(&chunk);
            }
            return (image_type(&data)? == mime).then_some(data);
        }
        None
    }

    async fn fetch(
        &self,
        service: &Service,
        source: Source,
        id: &str,
        size: u16,
    ) -> Option<Vec<u8>> {
        let _slot = self.slots.acquire().await.ok()?;
        if matches!(source, Source::Recording) {
            let art = service.recording_art(id).await.ok()?;
            if let Some(release) = art.release {
                let data = self.download(Source::Release, &release, size).await?;
                if !data.is_empty() || art.group.is_none() {
                    return Some(data);
                }
            }
            return self.download(Source::ReleaseGroup, &art.group?, size).await;
        }
        self.download(source, id, size).await
    }
}

fn image_type(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(b"\xff\xd8\xff") && data.ends_with(b"\xff\xd9") {
        Some("image/jpeg")
    } else if data.starts_with(b"\x89PNG\r\n\x1a\n") && data.ends_with(b"IEND\xaeB\x60\x82") {
        Some("image/png")
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    }
}

fn read(path: &Path) -> Option<Vec<u8>> {
    let meta = path.metadata().ok()?;
    if meta.len() > MAX_IMAGE as u64 {
        return None;
    }
    if meta.len() == 0 {
        return (meta.modified().ok()?.elapsed().ok()? < MISSING_TTL).then(Vec::new);
    }
    let bytes = fs::read(path).ok()?;
    image_type(&bytes)?;
    Some(bytes)
}

// Prune in batches so scrolling doesn't scan the cache on every thumbnail.
fn prune(dir: &Path, budget: u64) {
    let Ok(files) = fs::read_dir(dir) else {
        return;
    };
    let mut total = 0;
    let mut entries = vec![];
    for file in files.flatten() {
        let path = file.path();
        if path.extension().is_none_or(|ext| ext != "cover") {
            continue;
        }
        let Ok(meta) = file.metadata() else {
            continue;
        };
        let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        if meta.len() == 0 && modified.elapsed().is_ok_and(|age| age >= MISSING_TTL) {
            let _ = fs::remove_file(path);
            continue;
        }
        total += meta.len();
        entries.push((modified, meta.len(), path));
    }
    entries.sort_unstable();
    let mut count = entries.len();
    for (_, len, path) in entries {
        if total <= budget && count <= 1024 {
            break;
        }
        if fs::remove_file(path).is_ok() {
            total -= len;
            count -= 1;
        }
    }
}

fn store(path: PathBuf, bytes: &[u8], trim: bool) -> std::io::Result<()> {
    let dir = path.parent().unwrap();
    fs::create_dir_all(dir)?;
    let tmp = path.with_extension(format!("{}.part", rand::random::<u64>()));
    if let Err(err) = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, &path)) {
        let _ = fs::remove_file(tmp);
        return Err(err);
    }
    if trim {
        prune(dir, CACHE_BUDGET);
    }
    Ok(())
}

fn data_url(bytes: &[u8]) -> Option<String> {
    Some(format!(
        "data:{};base64,{}",
        image_type(bytes)?,
        STANDARD.encode(bytes)
    ))
}

#[tauri::command]
pub async fn catalog_artwork(
    window: WebviewWindow,
    state: State<'_, Backend>,
    service: State<'_, Service>,
    token: String,
    source: Source,
    id: String,
    size: u16,
) -> Result<Option<String>> {
    let s = current(&window, &state, &token)?;
    let id = mbid(&id)?;
    if !matches!(size, 250 | 500) {
        return Err("Unsupported thumbnail size.".into());
    }
    let dir = window
        .path()
        .app_cache_dir()
        .map_err(|_| "Cache unavailable.")?
        .join("catalog-art")
        .join(&s.profile);
    let key = format!("{}-{id}", source.name());
    let path = dir.join(format!("{key}-{size}.cover"));
    let file = path.clone();
    if let Ok(Some(bytes)) = tokio::task::spawn_blocking(move || {
        let hit = read(&file);
        // Saving an edition after viewing it can leave just the large copy.
        if size == 250 && hit.as_ref().is_none_or(Vec::is_empty) {
            return read(&dir.join(format!("{key}-500.cover")))
                .filter(|bytes| !bytes.is_empty())
                .or(hit);
        }
        hit
    })
    .await
    {
        // A fresh 404 marker is a cache hit with no URL.
        return Ok(data_url(&bytes));
    }

    let p = &s.discovery;
    let mut stop = p.cancel.subscribe();
    let archive = &service.archive;
    let data = tokio::select! {
        biased;
        _ = stop.wait_for(|v| *v == u64::MAX || !p.enabled()) => None,
        result = timeout(Duration::from_secs(18), archive.fetch(&service,source,&id,size)) => result.ok().flatten(),
    };
    let Some(bytes) = data else {
        return Ok(None);
    };
    let trim = archive
        .writes
        .fetch_add(1, Ordering::Relaxed)
        .is_multiple_of(16);
    Ok(tokio::task::spawn_blocking(move || {
        // A full or read-only cache must not hide a successfully downloaded cover.
        let _ = store(path, &bytes, trim);
        data_url(&bytes)
    })
    .await
    .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redirects_stay_on_the_archive_or_the_isolated_fixture() {
        let client = Client::new();
        let archive = Archive::new(client.clone(), "https://musicbrainz.org");
        for url in [
            "https://coverartarchive.org/release/",
            "https://archive.org/download/",
            "https://dn1.ca.archive.org/image.jpg",
        ] {
            assert!(archive.allowed(&Url::parse(url).unwrap()));
        }
        for url in [
            "http://archive.org/image",
            "https://archive.org.example.com/",
            "https://badarchive.org/",
            "https://user@archive.org/",
            "https://archive.org:8443/",
            "http://127.0.0.1:5555/",
        ] {
            assert!(!archive.allowed(&Url::parse(url).unwrap()));
        }
        let qa = Archive::new(client, "http://127.0.0.1:5555");
        assert!(qa.allowed(&Url::parse("http://127.0.0.1:5555/image").unwrap()));
        assert!(!qa.allowed(&Url::parse("http://127.0.0.1:5556/image").unwrap()));
        assert!(!qa.allowed(&Url::parse("https://archive.org/image").unwrap()));
    }

    #[test]
    fn disk_cache_reuses_covers_expires_misses_and_prunes_only_its_own_files() {
        let dir = std::env::temp_dir().join(format!("musika-art-{}", rand::random::<u128>()));
        let image = dir.join("image.cover");
        let missing = dir.join("missing.cover");
        let other = dir.join("other.txt");
        let bytes = include_bytes!("../../icons/32x32.png");
        store(image.clone(), bytes, true).unwrap();
        assert_eq!(read(&image).unwrap(), bytes);
        assert!(data_url(bytes)
            .unwrap()
            .starts_with("data:image/png;base64,"));
        store(missing.clone(), &[], false).unwrap();
        assert_eq!(read(&missing), Some(vec![]));
        assert_eq!(data_url(&[]), None);
        fs::File::options()
            .write(true)
            .open(&missing)
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH)
            .unwrap();
        assert_eq!(read(&missing), None);
        fs::write(&other, "unrelated").unwrap();
        prune(&dir, 0);
        assert!(!image.exists() && !missing.exists());
        fs::remove_file(other).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn malformed_and_oversize_cache_entries_are_misses() {
        let path =
            std::env::temp_dir().join(format!("musika-art-{}.cover", rand::random::<u128>()));
        assert!(data_url(b"<svg></svg>").is_none());
        fs::write(&path, b"\x89PNG\r\n\x1a\n").unwrap();
        assert_eq!(read(&path), None);
        let mut bytes = vec![0; MAX_IMAGE + 1];
        bytes[..12].copy_from_slice(b"RIFF0000WEBP");
        fs::write(&path, bytes).unwrap();
        assert_eq!(read(&path), None);
        fs::remove_file(path).unwrap();
    }
}
