use crate::{player::Message, Backend};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, time::Duration};
use tauri::State;

pub type Result<T> = std::result::Result<T, String>;
#[derive(Clone, Deserialize, Serialize)]
pub struct Login {
    pub server: String,
    pub username: String,
    pub secret: String,
    pub key: bool,
}
#[derive(Clone)]
pub struct Session {
    pub client: Client,
    auth: Login,
    pub profile: String,
    pub discovery: std::sync::Arc<crate::catalog::Profile>,
}
fn credential(service: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(service, "navidrome")
        .map_err(|_| "Could not open the OS credential store.".into())
}
fn forget(service: &str) -> Result<()> {
    match credential(service)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not delete the saved login. Check your system keychain.".into()),
    }
}
impl Session {
    pub fn new(mut auth: Login) -> Result<Self> {
        let mut url = Url::parse(auth.server.trim())
            .map_err(|_| "Enter a complete URL, including http:// or https://.")?;
        if !matches!(url.scheme(), "https" | "http")
            || url.host().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(
                "Use a server URL without credentials, query parameters or a fragment.".into(),
            );
        }
        if auth.secret.is_empty() || (!auth.key && auth.username.trim().is_empty()) {
            return Err("Enter your Navidrome credentials.".into());
        }
        let path = url
            .path()
            .trim_end_matches('/')
            .trim_end_matches("/rest")
            .to_owned();
        url.set_path(&path);
        auth.server = url.as_str().trim_end_matches('/').to_owned();
        auth.username = auth.username.trim().to_string();
        // Partition the local queue by account. Never use a raw key or password as a path.
        let profile = format!(
            "{:x}",
            md5::compute(format!(
                "{}\n{}",
                auth.server,
                if auth.key {
                    &auth.secret
                } else {
                    &auth.username
                }
            ))
        );
        let client = Client::builder()
            .user_agent(concat!("Musika/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(25))
            .build()
            .map_err(|_| "Unable to initialize networking.")?;
        Ok(Self {
            client,
            auth,
            profile,
            discovery: Default::default(),
        })
    }
    pub fn url(&self, endpoint: &str) -> Url {
        let mut u = Url::parse(&format!("{}/rest/{}.view", self.auth.server, endpoint))
            .expect("validated server");
        let mut q = u.query_pairs_mut();
        q.append_pair("c", "Musika")
            .append_pair("v", "1.16.1")
            .append_pair("f", "json");
        if self.auth.key {
            q.append_pair("apiKey", &self.auth.secret);
        } else {
            let salt = format!("{:032x}", rand::random::<u128>());
            let token = format!(
                "{:x}",
                md5::compute(format!("{}{}", self.auth.secret, salt))
            );
            q.append_pair("u", &self.auth.username)
                .append_pair("s", &salt)
                .append_pair("t", &token);
        }
        drop(q);
        u
    }
    pub async fn request(
        &self,
        endpoint: &str,
        params: &BTreeMap<String, String>,
    ) -> Result<Value> {
        const ALLOWED: &[&str] = &[
            "ping",
            "getArtists",
            "getArtist",
            "getAlbumList2",
            "getAlbum",
            "getLyricsBySongId",
            "search3",
            "getStarred2",
            "getPlaylists",
            "getPlaylist",
            "star",
            "unstar",
        ];
        const KEYS: &[&str] = &[
            "type",
            "size",
            "offset",
            "id",
            "artistId",
            "albumId",
            "query",
            "songCount",
            "songOffset",
            "artistCount",
            "albumCount",
            "albumOffset",
            "artistOffset",
        ];
        if !ALLOWED.contains(&endpoint) || params.keys().any(|k| !KEYS.contains(&k.as_str())) {
            return Err("Unknown library request.".into());
        }
        let res = self
            .client
            .get(self.url(endpoint))
            .query(params)
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "The server timed out. Check your connection."
                } else {
                    "Could not reach Navidrome. Check the address, network and TLS certificate."
                }
            })?;
        if endpoint == "getLyricsBySongId" && matches!(res.status().as_u16(), 404 | 501) {
            return Ok(Value::Null);
        }
        if !res.status().is_success() {
            return Err(format!(
                "Navidrome returned HTTP {}. Check the server URL and login.",
                res.status().as_u16()
            ));
        }
        let mut data = res
            .json::<Value>()
            .await
            .map_err(|_| "Expected a Navidrome JSON response. Check the server base path.")?;
        let body = data["subsonic-response"].take();
        if body["status"] != "ok" {
            return Err(match body["error"]["code"].as_u64() {
                Some(40 | 41 | 42 | 43 | 44) => {
                    "Sign-in rejected. Check the login method and credentials.".into()
                }
                Some(50) => "Your account cannot perform this action.".into(),
                Some(70) if matches!(endpoint, "getLyricsBySongId" | "getPlaylist") => {
                    return Ok(Value::Null)
                }
                Some(70) if endpoint == "getArtists" => {
                    return Ok(serde_json::json!({"artists":{"index":[]}}))
                }
                Some(70) => "This item is no longer available.".into(),
                _ => "Unexpected Navidrome response. Check the connection and API support.".into(),
            });
        }
        Ok(body)
    }
}
#[tauri::command]
pub async fn connect(
    state: State<'_, Backend>,
    login: Option<Login>,
    remember: bool,
) -> Result<Option<String>> {
    let _guard = state.connecting.lock().await;
    let restore = login.is_none();
    let auth = match login {
        Some(a) => a,
        None => match credential(&state.service)?.get_password() {
            Ok(s) => serde_json::from_str(&s).map_err(|_| "Saved login is invalid.")?,
            Err(keyring::Error::NoEntry) => return Ok(None),
            Err(_) => return Err("Unlock the OS credential store or sign in again.".into()),
        },
    };
    let session = Session::new(auth)?;
    session.request("ping", &BTreeMap::new()).await?;
    if !restore {
        if remember {
            credential(&state.service)?
                .set_password(&serde_json::to_string(&session.auth).unwrap())
                .map_err(|_| {
                    "Login verified. Could not save credentials. Disable Remember me and retry."
                })?;
        } else {
            forget(&state.service)?
        }
    }
    let url = session.auth.server.clone();
    if let Some(old) = state.session.write().unwrap().replace(session.clone()) {
        old.discovery.stop();
    }
    state.send(Message::Session(Some(session)))?;
    Ok(Some(url))
}
#[tauri::command]
pub async fn disconnect(state: State<'_, Backend>) -> Result<()> {
    let _guard = state.connecting.lock().await;
    if let Some(old) = state.session.write().unwrap().take() {
        old.discovery.stop();
    }
    state.send(Message::Session(None))?;
    forget(&state.service)
}
#[tauri::command]
pub async fn library(
    state: State<'_, Backend>,
    endpoint: String,
    params: BTreeMap<String, String>,
) -> Result<Value> {
    let session = state.current()?;
    let body = session.request(&endpoint, &params).await?;
    if matches!(endpoint.as_str(), "star" | "unstar") {
        if let Some(id) = params.get("id") {
            state.send(Message::Favorite(
                id.clone(),
                endpoint == "star",
                session.profile,
            ))?;
        }
    }
    Ok(body)
}
#[tauri::command]
pub async fn artwork(state: State<'_, Backend>, id: String, size: u16) -> Result<String> {
    let session = state.current()?;
    let mut res = session
        .client
        .get(session.url("getCoverArt"))
        .query(&[("id", id), ("size", size.clamp(64, 900).to_string())])
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| "Artwork unavailable")?;
    let kind = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    if !res.status().is_success()
        || !matches!(
            kind.as_str(),
            "image/png" | "image/jpeg" | "image/webp" | "image/avif" | "image/gif"
        )
    {
        return Err("Missing artwork".into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "Artwork unavailable")? {
        if data.len() + chunk.len() > 6 * 1024 * 1024 {
            return Err("Artwork too large".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(format!("data:{};base64,{}", kind, STANDARD.encode(data)))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn session(server: &str, key: bool) -> Session {
        Session::new(Login {
            server: server.into(),
            username: "júlia".into(),
            secret: "sample-credential".into(),
            key,
        })
        .unwrap()
    }
    #[test]
    fn credentials_are_exclusive() {
        let s = session("https://example.test/base/rest/", false);
        let a = s.url("ping");
        let b = s.url("ping");
        assert_eq!(a.path(), "/base/rest/ping.view");
        assert_ne!(a, b);
        assert!(!a.as_str().contains("sample-credential"));
        let q: BTreeMap<_, _> = a.query_pairs().collect();
        assert_eq!(
            q["t"],
            format!(
                "{:x}",
                md5::compute(format!("sample-credential{}", &q["s"]))
            )
        );
        let k = session("https://example.test", true).url("ping");
        assert!(k.as_str().contains("apiKey="));
        assert!(!k.as_str().contains("&u="));
    }
    pub fn mock(content: Vec<u8>, kind: &'static str) -> String {
        use std::io::{Read, Write};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut b = [0; 4096];
            let _ = s.read(&mut b);
            write!(s,"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: {kind}\r\nAccept-Ranges: bytes\r\nContent-Length: {}\r\n\r\n",content.len()).unwrap();
            let _ = s.write_all(&content);
        });
        format!("http://{addr}")
    }
    #[tokio::test]
    async fn mock_sign_in() {
        for (status, ok) in [("ok", true), ("failed", false)] {
            let data =
                serde_json::json!({"subsonic-response":{"status":status,"error":{"code":40}}});
            let server = mock(data.to_string().into_bytes(), "application/json");
            assert_eq!(
                session(&server, true)
                    .request("ping", &BTreeMap::new())
                    .await
                    .is_ok(),
                ok
            );
        }
        let s = session("http://127.0.0.1:1", true);
        assert!(!s
            .request("ping", &BTreeMap::new())
            .await
            .unwrap_err()
            .contains("sample-credential"));
        assert!(s.request("deleteUser", &BTreeMap::new()).await.is_err());
    }
}
