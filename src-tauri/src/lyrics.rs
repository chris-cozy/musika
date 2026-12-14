use crate::{api::Result, Backend};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    language: String,
    offset_ms: i64,
    synced: bool,
    lines: Vec<Line>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    text: String,
    start_ms: Option<u64>,
}

fn parse_track(track: &Value) -> Option<Lyrics> {
    let mut lines: Vec<Line> = track["line"]
        .as_array()?
        .iter()
        .filter_map(|raw| {
            let text = raw["value"].as_str()?.trim().to_owned();
            let start_ms = raw["start"].as_u64().filter(|n| *n <= u32::MAX as u64);
            Some(Line { text, start_ms })
        })
        .collect();
    if !lines.iter().any(|l| !l.text.is_empty()) {
        return None;
    }
    // Malformed timing should never cause words to disappear or turn a plain line into a seek.
    let synced = track["synced"] == true
        && lines
            .iter()
            .all(|l| l.text.is_empty() || l.start_ms.is_some());
    if synced {
        lines.retain(|l| l.start_ms.is_some());
        lines.sort_by_key(|l| l.start_ms);
    } else {
        for l in &mut lines {
            l.start_ms = None
        }
    }
    Some(Lyrics {
        language: track["lang"].as_str().unwrap_or("und").to_string(),
        offset_ms: track["offset"]
            .as_i64()
            .filter(|n| i32::try_from(*n).is_ok())
            .unwrap_or_default(),
        synced,
        lines,
    })
}
fn select(body: &Value) -> Option<Lyrics> {
    let mut plain = None;
    for track in body["lyricsList"]["structuredLyrics"]
        .as_array()?
        .iter()
        .filter_map(parse_track)
    {
        if track.synced {
            return Some(track);
        }
        if plain.is_none() {
            plain = Some(track)
        }
    }
    plain
}

#[tauri::command]
pub async fn lyrics(state: State<'_, Backend>, id: String) -> Result<Option<Lyrics>> {
    if id.trim().is_empty() {
        return Ok(None);
    }
    let session = state.current()?;
    let params = BTreeMap::from([("id".to_string(), id)]);
    let body = session.request("getLyricsBySongId", &params).await?;
    Ok(select(&body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::tests::{mock, session};
    use serde_json::json;
    #[tokio::test]
    async fn prefers_synced_even_if_second() {
        let body = json!({"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[
            {"line":[{"value":"Plain"}]},
            {"lang":"eng","offset":-600,"synced":true,"line":[{"start":3100,"value":"Second"},{"start":0,"value":"First"}]}
        ]}}});
        let server = mock(body.to_string().into_bytes(), "application/json");
        let response = session(&server, true)
            .request(
                "getLyricsBySongId",
                &BTreeMap::from([("id".into(), "id/+/1".into())]),
            )
            .await
            .unwrap();
        let t = select(&response).unwrap();
        assert_eq!(
            (t.language.as_str(), t.synced, t.offset_ms),
            ("eng", true, -600)
        );
        assert_eq!(
            serde_json::to_value(t).unwrap()["lines"][0],
            json!({"text":"First","startMs":0})
        )
    }
    #[test]
    fn plain_and_invalid_timing_remain_readable() {
        let t = parse_track(&json!({
            "synced": true, "line": [
                {"start":0,"value":"A"}, {"start":-1,"value":"B"}, {"value":42}, {"value":" C "}
            ]
        }))
        .unwrap();
        assert!(!t.synced);
        assert_eq!(t.lines.len(), 3);
        assert_eq!(t.lines[2].text, "C");
        assert!(t.lines.iter().all(|l| l.start_ms.is_none()));
        assert!(
            !parse_track(&json!({"line":[{"value":"Text"}]}))
                .unwrap()
                .synced
        );
    }
    #[test]
    fn missing_or_empty_returns_none() {
        for body in [
            json!({}),
            Value::Null,
            json!({"lyricsList":{"structuredLyrics":[{"line":"no"},{"line":[{"value":"  "}]}]}}),
        ] {
            assert!(select(&body).is_none())
        }
    }
}
