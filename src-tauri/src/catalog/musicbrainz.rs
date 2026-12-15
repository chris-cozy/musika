use super::{
    artwork::{Archive, ReleaseArt},
    mbid, Entry, Kind, Result, Track,
};
use reqwest::{Client, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tokio::{
    sync::Mutex,
    time::{sleep_until, Instant},
};

const BAD: &str = "MusicBrainz returned incomplete metadata.";
const LIMIT: usize = 6;

fn retry_message(status: StatusCode) -> Option<&'static str> {
    match status {
        StatusCode::SERVICE_UNAVAILABLE => {
            Some("MusicBrainz servers are temporarily unavailable (503). Please try again shortly.")
        }
        StatusCode::TOO_MANY_REQUESTS => {
            Some("MusicBrainz is limiting requests (429). Please try again shortly.")
        }
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Request {
    Search {
        kind: Kind,
        query: String,
        artist: Option<String>,
        offset: usize,
    },
    Editions {
        group: String,
    },
    Release {
        id: String,
    },
}

#[derive(Serialize)]
pub struct Page {
    rows: Vec<Entry>,
    next: Option<usize>,
}

pub struct Service {
    client: Client,
    origin: String,
    next: Mutex<Instant>,
    pub(super) archive: Archive,
}

impl Service {
    pub fn new(identifier: &str) -> std::result::Result<Self, reqwest::Error> {
        let client = Client::builder()
            .user_agent(concat!(
                "Musika/",
                env!("CARGO_PKG_VERSION"),
                " ( ",
                env!("CARGO_PKG_REPOSITORY"),
                " )"
            ))
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(15))
            .build()?;
        // The isolated smoke build must never send fixture searches to the public API.
        let origin = if identifier == "app.musika.testing02" {
            let port = std::env::var("MUSIKA_QA_CATALOG_PORT")
                .ok()
                .and_then(|s| s.parse::<u16>().ok())
                .unwrap_or(0);
            format!("http://127.0.0.1:{port}")
        } else {
            "https://musicbrainz.org".into()
        };
        Ok(Self {
            archive: Archive::new(client.clone(), &origin),
            client,
            origin,
            next: Mutex::new(Instant::now()),
        })
    }

    async fn get(&self, url: Url) -> Result<Value> {
        // A single clock for search, paging, artist browsing and edition details.
        let mut next = self.next.lock().await;
        sleep_until(*next).await;
        *next = Instant::now() + Duration::from_millis(1050);
        let mut response = self
            .client
            .get(url)
            .send()
            .await
            .map_err(|_| "Could not reach MusicBrainz.")?;
        if let Some(message) = retry_message(response.status()) {
            let delay = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|h| h.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(5)
                .clamp(5, 300);
            *next = Instant::now() + Duration::from_secs(delay);
            return Err(message.into());
        }
        drop(next);
        if !response.status().is_success() {
            return Err("MusicBrainz request failed.".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| BAD)? {
            if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
                return Err(BAD.into());
            }
            bytes.extend(chunk);
        }
        serde_json::from_slice(&bytes).map_err(|_| BAD.into())
    }

    // Only needed for song wishes saved before release IDs were retained.
    // Share the same rate limiter as searches and release lookups.
    pub(super) async fn recording_art(&self, id: &str) -> Result<ReleaseArt> {
        let mut url = Url::parse(&format!("{}/ws/2/recording/{}", self.origin, mbid(id)?)).unwrap();
        url.query_pairs_mut()
            .append_pair("fmt", "json")
            .append_pair("inc", "releases+release-groups");
        let response = self.get(url).await?;
        if response["id"] != id {
            return Err(BAD.into());
        }
        Ok(release_art(preferred_release(&response)))
    }

    pub async fn load(&self, request: Request) -> Result<Page> {
        let base = |path: &str| {
            let mut url = Url::parse(&format!("{}/ws/2/{path}", self.origin)).unwrap();
            url.query_pairs_mut().append_pair("fmt", "json");
            url
        };
        match request {
            Request::Search {
                kind,
                query,
                artist,
                offset,
            } => {
                let (entity, key) = match kind {
                    Kind::Song => ("recording", "recordings"),
                    Kind::Album => ("release-group", "release-groups"),
                    Kind::Artist => ("artist", "artists"),
                };
                let terms = if let Some(id) = artist {
                    format!("arid:{}", mbid(&id)?)
                } else {
                    expression(kind, &query)?
                };
                let mut url = base(entity);
                url.query_pairs_mut()
                    .append_pair("query", &terms)
                    .append_pair("limit", &LIMIT.to_string())
                    .append_pair("offset", &offset.to_string());
                let body = self.get(url).await?;
                let hits = body[key].as_array().ok_or(BAD)?;
                let end = offset + hits.len();
                let more = !hits.is_empty() && end < body["count"].as_u64().unwrap_or(0) as usize;
                Ok(Page {
                    rows: hits.iter().filter_map(|v| entry(v, kind).ok()).collect(),
                    next: more.then_some(end),
                })
            }
            Request::Editions { group } => {
                let group = mbid(&group)?;
                let mut rows = vec![];
                let mut offset = 0;
                loop {
                    let mut url = base("release");
                    url.query_pairs_mut()
                        .append_pair("release-group", &group)
                        .append_pair("inc", "artist-credits+media")
                        .append_pair("limit", "100")
                        .append_pair("offset", &offset.to_string());
                    let body = self.get(url).await?;
                    let releases = body["releases"].as_array().ok_or(BAD)?;
                    for release in releases {
                        let mut e = entry(release, Kind::Album)?;
                        e.group_id = group.clone();
                        e.note = edition_note(release);
                        rows.push((release["status"] != "Official", e));
                    }
                    offset += releases.len();
                    if releases.is_empty()
                        || offset >= body["release-count"].as_u64().ok_or(BAD)? as usize
                    {
                        break;
                    }
                }
                rows.sort_by_key(|(other, entry)| {
                    (*other, entry.date.is_empty(), entry.date.clone())
                });
                Ok(Page {
                    rows: rows.into_iter().map(|(_, e)| e).collect(),
                    next: None,
                })
            }
            Request::Release { id } => {
                let mut url = base(&format!("release/{}", mbid(&id)?));
                url.query_pairs_mut()
                    .append_pair("inc", "recordings+artist-credits+release-groups");
                let body = self.get(url).await?;
                if body["id"] != id {
                    return Err(BAD.into());
                }
                Ok(Page {
                    rows: vec![release(&body)?],
                    next: None,
                })
            }
        }
    }
}

// Never treat text from the search bar as a Lucene expression. All terms must
// match, but they can span a title and an artist in either order.
fn expression(kind: Kind, query: &str) -> Result<String> {
    let mut clauses = vec![];
    for word in query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(20)
    {
        let term = format!(
            "{}*",
            word.to_lowercase().chars().take(64).collect::<String>()
        );
        clauses.push(match kind {
            Kind::Song => format!("(recording:{term} OR artist:{term})"),
            Kind::Album => format!("(releasegroup:{term} OR artist:{term})"),
            Kind::Artist => format!("artist:{term}"),
        });
    }
    if clauses.is_empty() {
        return Err("Enter a title or artist.".into());
    }
    Ok(clauses.join(" AND "))
}

fn text(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or_default().to_owned()
}
fn credit(v: &Value) -> String {
    v["artist-credit"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| {
            let name = c["name"]
                .as_str()
                .or_else(|| c["artist"]["name"].as_str())
                .unwrap_or_default();
            format!("{name}{}", text(c, "joinphrase"))
        })
        .collect()
}
fn preferred_release(v: &Value) -> Option<&Value> {
    v["releases"].as_array()?.iter().min_by_key(|r| {
        (
            r["status"] != "Official",
            r["release-group"]["primary-type"] != "Album",
            r["date"].as_str().unwrap_or("9999"),
        )
    })
}

fn release_art(release: Option<&Value>) -> ReleaseArt {
    let r = release.unwrap_or(&Value::Null);
    ReleaseArt {
        release: mbid(&text(r, "id")).ok(),
        group: mbid(&text(&r["release-group"], "id")).ok(),
    }
}

fn entry(v: &Value, kind: Kind) -> Result<Entry> {
    let title = text(
        v,
        if kind == Kind::Artist {
            "name"
        } else {
            "title"
        },
    );
    if title.is_empty() {
        return Err(BAD.into());
    }
    let release = preferred_release(v);
    let album = release.map(|r| text(r, "title")).unwrap_or_default();
    Ok(Entry {
        kind,
        id: mbid(&text(v, "id"))?,
        title,
        artist: credit(v),
        duration: v["length"].as_f64().unwrap_or_default() / 1000.,
        date: v["first-release-date"]
            .as_str()
            .unwrap_or_else(|| v["date"].as_str().unwrap_or_default())
            .into(),
        note: text(v, "disambiguation"),
        album,
        cover: (kind == Kind::Song).then(|| release_art(release)),
        group_id: String::new(),
        tracks: vec![],
    })
}

fn edition_note(v: &Value) -> String {
    let media = v["media"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|m| text(m, "format"))
        .collect::<Vec<_>>();
    [
        text(v, "country"),
        media.join(" + "),
        text(v, "disambiguation"),
        text(v, "status"),
        text(v, "barcode"),
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join(" · ")
}

fn release(v: &Value) -> Result<Entry> {
    let mut album = entry(v, Kind::Album)?;
    album.group_id = mbid(&text(&v["release-group"], "id"))?;
    album.note = edition_note(v);
    for disc in v["media"].as_array().ok_or(BAD)? {
        let tracks = disc["tracks"].as_array().ok_or(BAD)?;
        if tracks.len() != disc["track-count"].as_u64().ok_or(BAD)? as usize {
            return Err(BAD.into());
        }
        for t in tracks {
            let r = &t["recording"];
            let mut artist = credit(t);
            if artist.is_empty() {
                artist = credit(r);
            }
            if artist.is_empty() {
                artist.clone_from(&album.artist);
            }
            let title = t["title"]
                .as_str()
                .or_else(|| r["title"].as_str())
                .ok_or(BAD)?;
            album.tracks.push(Track {
                id: mbid(&text(r, "id"))?,
                title: title.to_owned(),
                artist,
                duration: t["length"]
                    .as_f64()
                    .or_else(|| r["length"].as_f64())
                    .unwrap_or_default()
                    / 1000.,
                disc: disc["position"].as_u64().ok_or(BAD)?,
                number: text(t, "number"),
            });
        }
    }
    if album.tracks.is_empty() {
        return Err("This edition has no tracklist.".into());
    }
    Ok(album)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ID: &str = "00000000-0000-4000-8000-000000000001";

    #[test]
    fn distinguishes_unavailable_servers_from_rate_limits() {
        let unavailable = retry_message(StatusCode::SERVICE_UNAVAILABLE).unwrap();
        assert!(unavailable.contains("MusicBrainz servers") && unavailable.contains("503"));
        let limited = retry_message(StatusCode::TOO_MANY_REQUESTS).unwrap();
        assert!(limited.contains("limiting requests") && limited.contains("429"));
        assert!(retry_message(StatusCode::BAD_REQUEST).is_none());
        assert!(retry_message(StatusCode::OK).is_none());
    }
    #[test]
    fn searches_span_artist_and_title_without_user_lucene_operators() {
        let query = expression(Kind::Song, "Nóri * : (Foam)").unwrap();
        assert_eq!(
            query,
            "(recording:nóri* OR artist:nóri*) AND (recording:foam* OR artist:foam*)"
        );
        assert!(expression(Kind::Artist, "+:??").is_err());
        assert!(expression(Kind::Album, "Coast")
            .unwrap()
            .contains("releasegroup:coast*"));
    }
    #[test]
    fn credits_dates_and_durations_survive_conversion() {
        let group = "00000000-0000-4000-8000-000000000002";
        let v = json!({"id":ID, "title":"Tape", "length":202500, "first-release-date":"2020",
          "artist-credit":[{"name":"June","joinphrase":" & "},{"artist":{"name":"Tern"}}],
          "releases":[{"title":"B sides"},{"title":"Transit","status":"Official","id":ID,
          "release-group":{"id":group}}]});
        let hit = entry(&v, Kind::Song).unwrap();
        assert_eq!(hit.artist, "June & Tern");
        assert_eq!(hit.date, "2020");
        assert_eq!(hit.album, "Transit");
        let cover = hit.cover.unwrap();
        assert_eq!(cover.release.as_deref(), Some(ID));
        assert_eq!(cover.group.as_deref(), Some(group));
        assert_eq!(hit.duration, 202.5);
    }
    #[test]
    fn release_uses_recording_ids_and_rejects_truncation() {
        let mut album = json!({"id":ID,"title":"Moon","release-group":{"id":ID},
           "artist-credit":[{"name":"June"}],"media":[
           {"position":1,"track-count":1,"tracks":[{"number":"A1","recording":{"id":ID,"title":"Dawn"}}]},
           {"position":2,"track-count":1,"tracks":[{"title":"Sun","number":"1","recording":{"id":ID}}]}]});
        let parsed = release(&album).unwrap();
        assert_eq!(parsed.tracks.len(), 2);
        assert_eq!(parsed.tracks[0].number, "A1");
        assert_eq!(parsed.tracks[1].disc, 2);
        assert_eq!(parsed.tracks[1].artist, "June");
        assert_eq!(parsed.tracks[1].id, ID);
        album["media"][1]["track-count"] = json!(2);
        assert!(release(&album).is_err());
    }
}
