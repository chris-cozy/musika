//! Playlist mutations never enter the playback mailbox. The UI identifies
//! occurrences by offsets in a known server snapshot, including repeated songs.
use crate::{api::Session, Backend};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    time::Duration,
};
use tauri::{State, WebviewWindow};

#[derive(Deserialize)]
pub struct Details {
    name: String,
    comment: String,
    public: bool,
}

#[derive(Deserialize)]
pub struct Target {
    id: String,
    changed: Option<String>,
    songs: Vec<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Change {
    Append { songs: Vec<String> },
    Remove { indices: Vec<usize> },
    Reorder { order: Vec<usize> },
    Metadata { details: Details },
    Delete,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Mutation {
    Create {
        details: Details,
        songs: Vec<String>,
    },
    Edit {
        target: Target,
        change: Change,
    },
}

#[derive(Serialize, Debug)]
pub struct Saved {
    id: String,
    warning: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Failure {
    kind: &'static str,
    message: String,
}
type Result<T> = std::result::Result<T, Failure>;
type Fields = Vec<(&'static str, String)>;

fn rejected(message: impl Into<String>) -> Failure {
    Failure {
        kind: "rejected",
        message: message.into(),
    }
}
fn conflict() -> Failure {
    Failure {
        kind: "conflict",
        message:
            "This playlist changed on Navidrome. Review the refreshed list before editing again."
                .into(),
    }
}
fn uncertain() -> Failure {
    Failure{kind:"uncertain",message:"Navidrome did not confirm the change. Check the refreshed playlist before trying again.".into()}
}
fn validate(details: &Details) -> Result<()> {
    if details.name.trim().is_empty() {
        return Err(rejected("Enter a playlist name."));
    }
    Ok(())
}

fn append_songs(fields: &mut Fields, key: &'static str, songs: Vec<String>) -> Result<()> {
    if songs.len() > 50_000 {
        return Err(rejected(
            "Navidrome accepts up to 50,000 tracks per request.",
        ));
    }
    if songs.iter().any(|s| s.is_empty()) {
        return Err(rejected("A track has no server ID."));
    }
    fields.extend(songs.into_iter().map(|s| (key, s)));
    Ok(())
}

async fn post(s: &Session, endpoint: &str, fields: Fields) -> Result<Value> {
    // A sequence retains repeated form keys in playlist order.
    let response = s
        .client
        .post(s.url(endpoint))
        .form(&fields)
        .timeout(Duration::from_secs(40))
        .send()
        .await
        .map_err(|_| uncertain())?;
    match response.status().as_u16() {
        401 | 403 => return Err(rejected("Navidrome denied access to this playlist.")),
        413 => {
            return Err(rejected(
                "This playlist is too large for the server or proxy.",
            ))
        }
        400 | 404 | 405 => return Err(rejected("The server rejected this playlist request.")),
        200..=299 => {}
        _ => return Err(uncertain()),
    }
    let mut data = response.json::<Value>().await.map_err(|_| uncertain())?;
    let body = data["subsonic-response"].take();
    match body["status"].as_str() {
        Some("ok") => Ok(body),
        Some("failed") => Err(match body["error"]["code"].as_u64() {
            Some(40..=44) => rejected("Sign in to Navidrome again."),
            Some(50) => rejected("You do not have permission to edit this playlist."),
            Some(70) => conflict(),
            _ => {
                rejected("Navidrome rejected this change. Check the playlist and your permissions.")
            }
        }),
        _ => Err(uncertain()),
    }
}

fn metadata(id: &str, d: Details) -> Fields {
    vec![
        ("playlistId", id.to_owned()),
        ("name", d.name.trim().to_owned()),
        ("comment", d.comment),
        ("public", d.public.to_string()),
    ]
}

fn verify(target: &Target, list: &Value) -> Result<()> {
    if list["readonly"] == true
        || list["readOnly"] == true
        || list["smart"] == true
        || !list["validUntil"].is_null()
    {
        return Err(rejected("This playlist is read-only."));
    }
    let entries = list["entry"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if list["id"].as_str() != Some(&target.id)
        || target
            .changed
            .as_deref()
            .is_some_and(|changed| list["changed"].as_str() != Some(changed))
        || list["songCount"]
            .as_u64()
            .is_some_and(|n| n != entries.len() as u64)
        || entries.len() != target.songs.len()
        || entries
            .iter()
            .zip(&target.songs)
            .any(|(e, id)| e["id"].as_str() != Some(id))
    {
        return Err(conflict());
    }
    Ok(())
}

fn edit_fields(target: &Target, change: Change) -> Result<(&'static str, Fields)> {
    let mut fields = vec![("playlistId", target.id.clone())];
    let n = target.songs.len();
    let valid = |v: &[usize]| {
        !v.is_empty()
            && v.iter().all(|i| *i < n)
            && v.iter().collect::<HashSet<_>>().len() == v.len()
    };
    match change {
        Change::Delete => return Ok(("deletePlaylist", vec![("id", target.id.clone())])),
        Change::Metadata { details } => {
            validate(&details)?;
            fields = metadata(&target.id, details);
        }
        Change::Append { songs } if !songs.is_empty() => {
            append_songs(&mut fields, "songIdToAdd", songs)?
        }
        Change::Remove { mut indices } if valid(&indices) => {
            indices.sort_unstable_by(|a, b| b.cmp(a));
            fields.extend(
                indices
                    .into_iter()
                    .map(|i| ("songIndexToRemove", i.to_string())),
            );
        }
        Change::Reorder { order } if order.len() == n && valid(&order) => {
            append_songs(
                &mut fields,
                "songId",
                order.into_iter().map(|i| target.songs[i].clone()).collect(),
            )?;
            return Ok(("createPlaylist", fields));
        }
        _ => return Err(rejected("Invalid playlist selection.")),
    }
    Ok(("updatePlaylist", fields))
}

async fn execute(s: &Session, mutation: Mutation) -> Result<Saved> {
    match mutation {
        Mutation::Create { details, songs } => {
            validate(&details)?;
            let mut fields = vec![("name", details.name.trim().to_owned())];
            append_songs(&mut fields, "songId", songs)?;
            let body = post(s, "createPlaylist", fields).await?;
            let id = body["playlist"]["id"]
                .as_str()
                .filter(|id| !id.is_empty())
                .ok_or_else(uncertain)?
                .to_owned();
            // Creation and metadata are separate API calls. Once the ID exists,
            // report partial success instead of offering to create a second list.
            let needs_update =
                details.public || !details.comment.is_empty() || body["playlist"]["public"] == true;
            let warning = if needs_update
                && post(s, "updatePlaylist", metadata(&id, details))
                    .await
                    .is_err()
            {
                Some("Playlist created. Check the description and visibility in Edit playlist before retrying those settings.".to_string())
            } else {
                None
            };
            Ok(Saved { id, warning })
        }
        Mutation::Edit { target, change } => {
            let (endpoint, fields) = edit_fields(&target, change)?;
            let current = s
                .request(
                    "getPlaylist",
                    &BTreeMap::from([("id".into(), target.id.clone())]),
                )
                .await
                .map_err(rejected)?;
            verify(&target, &current["playlist"])?;
            post(s, endpoint, fields).await?;
            Ok(Saved {
                id: target.id,
                warning: None,
            })
        }
    }
}

#[tauri::command]
pub async fn mutate_playlist(
    window: WebviewWindow,
    state: State<'_, Backend>,
    mutation: Mutation,
) -> Result<Saved> {
    if window.label() != "main" {
        return Err(rejected("Open Musika to edit playlists."));
    }
    // Serialize writes with account changes and never send them on a new session.
    let s = state.current().map_err(rejected)?;
    let _guard = state.connecting.lock().await;
    if state.current().map_err(rejected)?.profile != s.profile {
        return Err(rejected("Account changed."));
    }
    execute(&s, mutation).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::tests::session;
    use serde_json::json;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
    };

    fn target() -> Target {
        Target {
            id: "p".into(),
            changed: Some("1".into()),
            songs: vec!["a".into(), "b".into(), "a".into()],
        }
    }
    fn data() -> Value {
        json!({"id":"p","changed":"1","songCount":3,"entry":[{"id":"a"},{"id":"b"},{"id":"a"}]})
    }

    #[test]
    fn protects_readonly_and_stale_snapshots() {
        let mut p = data();
        verify(&target(), &p).unwrap();
        for key in ["readonly", "readOnly", "smart", "validUntil"] {
            let mut smart = data();
            smart[key] = json!(true);
            assert_eq!(verify(&target(), &smart).unwrap_err().kind, "rejected");
        }
        p["entry"][1]["id"] = json!("a");
        assert_eq!(verify(&target(), &p).unwrap_err().kind, "conflict");
        p = data();
        p["changed"] = json!("2");
        assert!(verify(&target(), &p).is_err());
        p = data();
        p["songCount"] = json!(4);
        assert!(verify(&target(), &p).is_err());
    }
    #[test]
    fn position_operations_require_real_occurrences() {
        let t = target();
        let (endpoint, f) = edit_fields(
            &t,
            Change::Reorder {
                order: vec![0, 2, 1],
            },
        )
        .unwrap();
        assert_eq!(endpoint, "createPlaylist");
        assert_eq!(
            f.iter().map(|(_, v)| v.as_str()).collect::<Vec<_>>(),
            ["p", "a", "a", "b"]
        );
        for order in [vec![0, 0, 1], vec![0, 1], vec![1, 2, 3]] {
            assert!(edit_fields(&t, Change::Reorder { order }).is_err())
        }
        let (endpoint, f) = edit_fields(
            &t,
            Change::Remove {
                indices: vec![0, 2],
            },
        )
        .unwrap();
        assert_eq!(endpoint, "updatePlaylist");
        assert_eq!(f[1], ("songIndexToRemove", "2".into()));
        assert_eq!(f[2], ("songIndexToRemove", "0".into()));
        assert!(edit_fields(
            &t,
            Change::Remove {
                indices: vec![0, 0]
            }
        )
        .is_err());
        assert!(edit_fields(
            &t,
            Change::Append {
                songs: vec!["x".into(); 50001]
            }
        )
        .is_err());
    }

    fn mock(replies: Vec<Value>, key: bool) -> (Session, thread::JoinHandle<Vec<String>>) {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let s = session(&format!("http://{}", socket.local_addr().unwrap()), key);
        let handle = thread::spawn(move || {
            let mut requests = vec![];
            for body in replies {
                let (mut stream, _) = socket.accept().unwrap();
                let mut request = vec![];
                loop {
                    let mut buf = [0; 4096];
                    let n = stream.read(&mut buf).unwrap();
                    assert!(n > 0);
                    request.extend_from_slice(&buf[..n]);
                    if let Some(i) = request.windows(4).position(|v| v == b"\r\n\r\n") {
                        let head = String::from_utf8_lossy(&request[..i]).to_lowercase();
                        let len = head
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length: "))
                            .unwrap_or("0")
                            .parse::<usize>()
                            .unwrap();
                        if request.len() >= i + 4 + len {
                            break;
                        }
                    }
                }
                requests.push(String::from_utf8(request).unwrap());
                let json = json!({"subsonic-response":body}).to_string();
                write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",json.len(),json).unwrap()
            }
            requests
        });
        (s, handle)
    }
    fn create() -> Mutation {
        Mutation::Create {
            details: Details {
                name: "Tea & rain".into(),
                public: true,
                comment: "small + calm".into(),
            },
            songs: vec!["abc&1".into(), "2".into(), "abc&1".into()],
        }
    }
    #[tokio::test]
    async fn form_encoding_credentials_and_partial_create() {
        for key in [true, false] {
            let (s, received) = mock(
                vec![
                    json!({"status":"ok","playlist":{"id":"p"}}),
                    json!({"status":"failed","error":{"code":50}}),
                ],
                key,
            );
            let saved = execute(&s, create()).await.unwrap();
            assert_eq!(saved.id, "p");
            assert!(saved.warning.is_some());
            let requests = received.join().unwrap();
            assert!(requests[0].starts_with("POST /rest/createPlaylist.view?"));
            assert!(
                requests[0].ends_with("name=Tea+%26+rain&songId=abc%261&songId=2&songId=abc%261")
            );
            assert!(requests[1].starts_with("POST /rest/updatePlaylist.view?"));
            assert!(requests[1].contains("comment=small+%2B+calm&public=true"));
            for r in requests {
                assert_eq!(r.contains("apiKey="), key);
                assert_eq!(r.contains("&t="), !key);
            }
        }
    }
    #[tokio::test]
    async fn refuses_stale_delete_before_post() {
        let mut list = data();
        list["changed"] = json!("later");
        let (s, received) = mock(vec![json!({"status":"ok","playlist":list})], true);
        let fail = execute(
            &s,
            Mutation::Edit {
                target: target(),
                change: Change::Delete,
            },
        )
        .await
        .unwrap_err();
        assert_eq!(fail.kind, "conflict");
        assert!(received.join().unwrap()[0].starts_with("GET /rest/getPlaylist.view?"));
    }
    #[tokio::test]
    async fn unconfirmed_creation_is_never_retried() {
        let (s, received) = mock(vec![json!({"status":"ok"})], true);
        assert_eq!(execute(&s, create()).await.unwrap_err().kind, "uncertain");
        assert_eq!(received.join().unwrap().len(), 1);
        let _ = execute(&s, create()).await.expect_err("unreachable server");
    }
}
