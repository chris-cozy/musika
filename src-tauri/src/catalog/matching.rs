use super::{Entry, Kind, Result, Session};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use unicode_normalization::UnicodeNormalization;

const INCOMPLETE: &str = "Incomplete library results. Retry the ownership check.";
const LIMIT: usize = 100;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Owned,
    Missing,
    Uncertain,
}
use Status::*;

#[derive(Serialize)]
pub struct Check {
    status: Status,
    local: Option<Value>,
    tracks: Vec<Status>,
}

impl Check {
    fn new(status: Status) -> Self {
        Self {
            status,
            local: None,
            tracks: vec![],
        }
    }
    fn found(row: &Value) -> Self {
        Self {
            status: Owned,
            local: Some(row.clone()),
            tracks: vec![],
        }
    }
}

// Preserve version words, accents and punctuation inside names. Do not collapse
// live takes, remixes or differently credited recordings to the same key.
fn normalized(s: &str) -> String {
    s.nfkc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
fn same(a: &str, b: &str) -> bool {
    !a.trim().is_empty() && normalized(a) == normalized(b)
}
fn field<'a>(row: &'a Value, name: &str) -> &'a str {
    row[name].as_str().unwrap_or_default()
}
fn artist_matches(v: &Value, artist: &str) -> bool {
    same(field(v, "displayArtist"), artist)
        || (field(v, "displayArtist").is_empty() && same(field(v, "artist"), artist))
}
fn id_matches(v: &Value, id: &str) -> bool {
    !id.is_empty() && field(v, "musicBrainzId").eq_ignore_ascii_case(id)
}

fn recording(
    rows: &[Value],
    id: &str,
    title: &str,
    artist: &str,
    duration: f64,
    ambiguous_version: bool,
) -> (Status, Option<usize>) {
    if let Some(index) = rows.iter().position(|r| id_matches(r, id)) {
        return (Owned, Some(index));
    }
    let mut found = None;
    for (index, row) in rows.iter().enumerate() {
        if !same(field(row, "title"), title)
            || !artist_matches(row, artist)
            || !field(row, "musicBrainzId").is_empty()
        {
            continue;
        }
        let seconds = row["duration"].as_f64().unwrap_or_default();
        if seconds <= 0. || duration <= 0. {
            return (Uncertain, None);
        }
        if (seconds - duration).abs() > 2. {
            continue;
        }
        if found.is_some() || ambiguous_version {
            return (Uncertain, None);
        }
        found = Some(index);
    }
    (if found.is_some() { Owned } else { Missing }, found)
}

fn album_tracks(album: &Value, entry: &Entry) -> Result<Check> {
    let songs = album["song"].as_array().ok_or(INCOMPLETE)?;
    if album["songCount"]
        .as_u64()
        .is_some_and(|n| n as usize != songs.len())
        || songs.iter().any(|s| {
            field(s, "id").is_empty()
                || (!field(s, "albumId").is_empty() && s["albumId"] != album["id"])
        })
    {
        return Err(INCOMPLETE.into());
    }
    let mut tracks = vec![Missing; entry.tracks.len()];
    let mut used = std::collections::HashSet::new();
    for (i, t) in entry.tracks.iter().enumerate() {
        let (status, index) = recording(songs, &t.id, &t.title, &t.artist, t.duration, false);
        tracks[i] = status;
        if let Some(index) = index {
            // Repeated recordings require distinct track occurrences.
            if !used.insert(field(&songs[index], "id")) {
                let another = songs
                    .iter()
                    .any(|s| id_matches(s, &t.id) && used.insert(field(s, "id")));
                if !another {
                    tracks[i] = Uncertain;
                }
            }
        }
    }
    let status = if tracks.contains(&Uncertain) {
        Uncertain
    } else if tracks.is_empty() || tracks.contains(&Missing) {
        Missing
    } else {
        Owned
    };
    Ok(Check {
        status,
        local: None,
        tracks,
    })
}

async fn candidates(s: &Session, kind: Kind, query: &str) -> Result<Vec<Value>> {
    let key = match kind {
        Kind::Song => "song",
        Kind::Album => "album",
        Kind::Artist => "artist",
    };
    let mut params = BTreeMap::from([("query".into(), query.to_owned())]);
    for name in ["song", "artist", "album"] {
        params.insert(
            format!("{name}Count"),
            if name == key { LIMIT } else { 0 }.to_string(),
        );
    }
    let body = s.request("search3", &params).await?;
    let page = &body["searchResult3"];
    if !page.is_object() {
        return Err(INCOMPLETE.into());
    }
    let rows = match &page[key] {
        Value::Null => vec![],
        Value::Array(a) => a.clone(),
        _ => return Err(INCOMPLETE.into()),
    };
    if rows.len() >= LIMIT || rows.iter().any(|v| field(v, "id").is_empty()) {
        return Err(INCOMPLETE.into());
    }
    Ok(rows)
}

pub async fn check(s: &Session, e: &Entry) -> Result<Check> {
    if e.title.trim().is_empty() {
        return Err(INCOMPLETE.into());
    }
    let group = e.kind == Kind::Album && e.group_id.is_empty();
    let mut rows = vec![];
    if !group {
        rows = candidates(s, e.kind, &super::mbid(&e.id)?).await?;
        rows.retain(|v| id_matches(v, &e.id));
        if e.kind != Kind::Album && !rows.is_empty() {
            return Ok(Check::found(&rows[0]));
        }
    }
    if rows.is_empty() {
        if e.title.trim().chars().count() < 2 {
            return Ok(Check::new(Uncertain));
        }
        rows = candidates(s, e.kind, &e.title).await?;
    }
    if e.kind == Kind::Song {
        let (status, index) = recording(
            &rows,
            &e.id,
            &e.title,
            &e.artist,
            e.duration,
            !e.note.is_empty(),
        );
        return Ok(index.map_or_else(|| Check::new(status), |i| Check::found(&rows[i])));
    }
    rows.retain(|r| {
        (!group && id_matches(r, &e.id))
            || (same(field(r, "name"), &e.title)
                // An album can be tagged with a different edition. Check its
                // actual tracklist before treating the selected wish as complete.
                && (e.kind == Kind::Album || field(r, "musicBrainzId").is_empty())
                && (if e.kind == Kind::Artist {
                    e.note.is_empty()
                } else {
                    artist_matches(r, &e.artist)
                }))
    });
    if rows.len() > 1 {
        return Ok(Check::new(Uncertain));
    }
    let Some(candidate) = rows.first() else {
        return Ok(Check {
            tracks: vec![Missing; e.tracks.len()],
            ..Check::new(Missing)
        });
    };
    if e.kind == Kind::Artist || group {
        return Ok(Check::found(candidate));
    }
    let id = field(candidate, "id");
    let body = s
        .request("getAlbum", &BTreeMap::from([("id".into(), id.to_owned())]))
        .await?;
    let album = &body["album"];
    if album["id"] != id {
        return Err(INCOMPLETE.into());
    }
    album_tracks(album, e)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn recordings_require_identifiers_or_a_single_clear_match() {
        let track = json!({"title":"Low  Tide","artist":"Pale Coast","duration":210});
        let version = json!({"title":"Low Tide (live)","artist":"Pale Coast","duration":210});
        let other = json!({"title":"Low Tide","artist":"Pale Coast","duration":210,"musicBrainzId":"another"});
        let matched = json!({"musicBrainzId":"recording"});
        let check = |rows: &[Value], duration| {
            recording(rows, "recording", "low tide", "PALE COAST", duration, false).0
        };
        assert_eq!(check(&[track.clone(), matched], 45.), Owned);
        assert_eq!(check(std::slice::from_ref(&track), 208.), Owned);
        assert_eq!(check(std::slice::from_ref(&track), 207.), Missing);
        assert_eq!(check(&[other, version], 210.), Missing);
        assert_eq!(check(std::slice::from_ref(&track), 0.), Uncertain);
        assert_eq!(
            recording(
                std::slice::from_ref(&track),
                "recording",
                "Low Tide",
                "Pale Coast",
                210.,
                true
            )
            .0,
            Uncertain
        );
        assert_eq!(check(&[track.clone(), track], 210.), Uncertain);
    }

    #[test]
    fn albums_require_distinct_occurrences_on_one_complete_server_album() {
        let e: Entry = serde_json::from_value(json!({"id":"edition","kind":"album","title":"Moon",
        "tracks":[
          {"id":"a","title":"Intro","artist":"M","duration":27,"disc":1,"number":"1"},
          {"id":"b","title":"Rising","artist":"M","duration":190,"disc":2,"number":"1"}
        ]}))
        .unwrap();
        let mut a = json!({"id":"1","song":[{"albumId":"1","id":"01","musicBrainzId":"a"}]});
        assert_eq!(album_tracks(&a, &e).unwrap().tracks, [Owned, Missing]);
        a["song"]
            .as_array_mut()
            .unwrap()
            .push(json!({"albumId":"1","id":"02","artist":"M","title":"Rising","duration":190}));
        assert_eq!(album_tracks(&a, &e).unwrap().status, Owned);
        a["song"][1]["id"] = json!("01");
        assert_eq!(album_tracks(&a, &e).unwrap().status, Uncertain);
        a["song"][1]["albumId"] = json!("2");
        assert!(album_tracks(&a, &e).is_err());
        a["song"][1]["albumId"] = json!("1");
        a["songCount"] = json!(3);
        assert!(album_tracks(&a, &e).is_err());
    }
}
