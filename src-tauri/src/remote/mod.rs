//! Sending transcripts to Notion and Confluence (#75–#77): one HTTP layer
//! with throttling, retries after 429, cancelling and errors the UI can
//! explain. Each target only builds its requests; the content is made in the
//! frontend (src/lib/export/remote/).

pub mod confluence;
pub mod notion;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Runtime};

/// Notion allows about three requests per second; Confluence is fine with it too.
const MIN_GAP: Duration = Duration::from_millis(340);
const MAX_RETRIES: u32 = 3;
/// Longest wait after a 429 before giving up on this request.
const MAX_RETRY_WAIT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum RemoteError {
    /// No token in the credential store.
    #[error("no token")]
    NoToken,
    /// The token is wrong or expired.
    #[error("unauthorized")]
    Unauthorized,
    /// The token is fine, but may not see or change this.
    #[error("forbidden: {0}")]
    Forbidden(String),
    /// Not there, or not shared with the integration.
    #[error("not found: {0}")]
    NotFound(String),
    /// A page with this title exists already.
    #[error("exists: {0}")]
    Exists(String),
    /// No connection to the server.
    #[error("offline: {0}")]
    Offline(String),
    /// The server's certificate is not trusted on this computer.
    #[error("certificate: {0}")]
    Certificate(String),
    #[error("rate limited")]
    RateLimited,
    #[error("too large: {0}")]
    TooLarge(String),
    #[error("cancelled")]
    Cancelled,
    /// The address is not a usable https URL.
    #[error("invalid address")]
    InvalidAddress,
    #[error("{status}: {message}")]
    Other { status: u16, message: String },
}

impl From<crate::secrets::SecretError> for RemoteError {
    fn from(e: crate::secrets::SecretError) -> Self {
        match e {
            crate::secrets::SecretError::Missing => Self::NoToken,
            other => Self::Other { status: 0, message: other.to_string() },
        }
    }
}

#[derive(Default)]
pub struct RemoteState {
    cancel: AtomicBool,
    last: tokio::sync::Mutex<Option<Instant>>,
}

impl RemoteState {
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }

    /// Called at the start of a send, so an old cancel does not stop it.
    pub fn reset(&self) {
        self.cancel.store(false, Ordering::SeqCst);
    }

    pub fn check(&self) -> Result<(), RemoteError> {
        if self.cancel.load(Ordering::SeqCst) {
            Err(RemoteError::Cancelled)
        } else {
            Ok(())
        }
    }

    async fn throttle(&self) {
        let mut last = self.last.lock().await;
        if let Some(at) = *last {
            let since = at.elapsed();
            if since < MIN_GAP {
                tokio::time::sleep(MIN_GAP - since).await;
            }
        }
        *last = Some(Instant::now());
    }

    /// Sleeps, but wakes up early when cancelled.
    async fn wait(&self, total: Duration) -> Result<(), RemoteError> {
        let until = Instant::now() + total;
        while Instant::now() < until {
            self.check()?;
            tokio::time::sleep(Duration::from_millis(100).min(until - Instant::now())).await;
        }
        self.check()
    }
}

/// How each service turns an error response into a `RemoteError`.
pub type Classify = fn(u16, &Value) -> RemoteError;

/// The usual meaning of a status code; `message` from the body if any.
pub fn classify_status(status: u16, body: &Value) -> RemoteError {
    let message = message_of(body);
    match status {
        401 => RemoteError::Unauthorized,
        403 => RemoteError::Forbidden(message),
        404 => RemoteError::NotFound(message),
        409 => RemoteError::Exists(message),
        413 => RemoteError::TooLarge(message),
        429 => RemoteError::RateLimited,
        _ => RemoteError::Other { status, message },
    }
}

/// A readable message from an error body (Notion: `message`, Confluence:
/// `message` or `errors[0].title`), else the body as text.
pub fn message_of(body: &Value) -> String {
    if let Some(m) = body.get("message").and_then(Value::as_str) {
        return m.to_string();
    }
    if let Some(m) = body
        .pointer("/errors/0/title")
        .or_else(|| body.pointer("/errors/0/message"))
        .and_then(Value::as_str)
    {
        return m.to_string();
    }
    match body {
        Value::Null => String::new(),
        Value::String(s) => s.chars().take(300).collect(),
        other => other.to_string().chars().take(300).collect(),
    }
}

pub fn client() -> Result<reqwest::Client, RemoteError> {
    reqwest::Client::builder()
        .user_agent(concat!("Wortlaut/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| RemoteError::Other { status: 0, message: e.to_string() })
}

/// A transport error as offline, certificate or other.
fn transport_error(e: &reqwest::Error) -> RemoteError {
    let mut text = e.to_string();
    let mut source = std::error::Error::source(e);
    while let Some(s) = source {
        text.push_str(": ");
        text.push_str(&s.to_string());
        source = s.source();
    }
    let lower = text.to_lowercase();
    if lower.contains("certificate") || lower.contains("unknownissuer") || lower.contains("invalid peer") {
        RemoteError::Certificate(text)
    } else if e.is_connect() || e.is_timeout() || lower.contains("dns") {
        RemoteError::Offline(text)
    } else {
        RemoteError::Other { status: 0, message: text }
    }
}

/// Sends a request built by `make` (again for each retry) and returns the
/// JSON body (`Null` when empty). Waits between requests, retries after 429
/// and 529 as the server asks, and stops when cancelled.
pub async fn request(
    state: &RemoteState,
    make: impl Fn() -> reqwest::RequestBuilder,
    classify: Classify,
) -> Result<Value, RemoteError> {
    let mut attempt = 0;
    loop {
        state.check()?;
        state.throttle().await;
        let response = make().send().await.map_err(|e| transport_error(&e))?;
        let status = response.status().as_u16();
        if (status == 429 || status == 529) && attempt < MAX_RETRIES {
            attempt += 1;
            let seconds = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.trim().parse::<u64>().ok())
                .unwrap_or(1 << attempt);
            state.wait(Duration::from_secs(seconds).min(MAX_RETRY_WAIT)).await?;
            continue;
        }
        let text = response.text().await.map_err(|e| transport_error(&e))?;
        let body: Value = if text.trim().is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::String(text))
        };
        if (200..300).contains(&status) {
            return Ok(body);
        }
        return Err(classify(status, &body));
    }
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

/// `remote://progress`: how many of the requests of a send are done.
pub fn progress<R: Runtime>(app: &AppHandle<R>, done: usize, total: usize) {
    let _ = app.emit("remote://progress", Progress { done, total });
}

/// A base URL the user typed: https only, without trailing slash. Plain http
/// only for localhost (the Data Center test server).
pub fn base_url(input: &str) -> Result<String, RemoteError> {
    let trimmed = input.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(trimmed).map_err(|_| RemoteError::InvalidAddress)?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(RemoteError::InvalidAddress);
    }
    if url.host_str().is_none_or(str::is_empty) || url.query().is_some() {
        return Err(RemoteError::InvalidAddress);
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
pub mod testserver {
    //! A tiny HTTP server for tests: answers each request with the next
    //! canned response and records what it got.

    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[derive(Debug, Clone)]
    pub struct Seen {
        pub method: String,
        pub path: String,
        pub headers: String,
        pub body: String,
    }

    pub struct Server {
        pub base: String,
        pub seen: Arc<Mutex<Vec<Seen>>>,
    }

    /// `responses`: (status, extra headers, body).
    pub async fn start(responses: Vec<(u16, &'static str, String)>) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            for (status, headers, body) in responses {
                let Ok((mut socket, _)) = listener.accept().await else { return };
                let mut buf = Vec::new();
                let mut chunk = [0u8; 8192];
                // Read the head, then as much body as Content-Length says.
                let (head_end, length) = loop {
                    let n = socket.read(&mut chunk).await.unwrap();
                    if n == 0 {
                        break (buf.len(), 0);
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        let head = String::from_utf8_lossy(&buf[..i]).to_lowercase();
                        let length = head
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length:"))
                            .and_then(|v| v.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        break (i + 4, length);
                    }
                };
                while buf.len() < head_end + length {
                    let n = socket.read(&mut chunk).await.unwrap();
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                }
                let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
                let mut first = head.lines().next().unwrap_or("").split(' ');
                log.lock().unwrap().push(Seen {
                    method: first.next().unwrap_or("").to_string(),
                    path: first.next().unwrap_or("").to_string(),
                    headers: head.clone(),
                    body: String::from_utf8_lossy(&buf[head_end..]).to_string(),
                });
                let reply = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n{headers}\r\n{body}",
                    body.len()
                );
                socket.write_all(reply.as_bytes()).await.unwrap();
                let _ = socket.shutdown().await;
            }
        });
        Server { base, seen }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_addresses() {
        assert_eq!(base_url(" https://firma.atlassian.net/ ").unwrap(), "https://firma.atlassian.net");
        assert_eq!(base_url("https://wiki.firma.de/confluence").unwrap(), "https://wiki.firma.de/confluence");
        assert_eq!(base_url("http://localhost:8090").unwrap(), "http://localhost:8090");
        assert_eq!(base_url("http://wiki.firma.de"), Err(RemoteError::InvalidAddress));
        assert_eq!(base_url("wiki.firma.de"), Err(RemoteError::InvalidAddress));
        assert_eq!(base_url("https://x.de/?a=1"), Err(RemoteError::InvalidAddress));
    }

    #[test]
    fn reads_messages() {
        let notion = serde_json::json!({"object": "error", "code": "unauthorized", "message": "API token is invalid."});
        assert_eq!(message_of(&notion), "API token is invalid.");
        let confluence = serde_json::json!({"errors": [{"status": 400, "title": "A page with this title already exists"}]});
        assert_eq!(message_of(&confluence), "A page with this title already exists");
        assert_eq!(classify_status(401, &Value::Null), RemoteError::Unauthorized);
        assert_eq!(classify_status(500, &Value::Null), RemoteError::Other { status: 500, message: String::new() });
    }

    #[tokio::test]
    async fn retries_after_429() {
        let server = testserver::start(vec![
            (429, "Retry-After: 1\r\n", "{}".into()),
            (200, "", r#"{"ok":true}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let client = client().unwrap();
        let started = Instant::now();
        let body = request(&state, || client.get(format!("{}/x", server.base)), classify_status)
            .await
            .unwrap();
        assert_eq!(body["ok"], true);
        assert!(started.elapsed() >= Duration::from_secs(1));
        assert_eq!(server.seen.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn classifies_errors() {
        let server = testserver::start(vec![(403, "", r#"{"message":"no"}"#.into())]).await;
        let state = RemoteState::default();
        let client = client().unwrap();
        let err = request(&state, || client.get(format!("{}/x", server.base)), classify_status)
            .await
            .unwrap_err();
        assert_eq!(err, RemoteError::Forbidden("no".into()));
    }

    #[tokio::test]
    async fn stops_when_cancelled_and_offline() {
        let state = RemoteState::default();
        state.cancel();
        let client = client().unwrap();
        let err = request(&state, || client.get("http://127.0.0.1:9/x"), classify_status).await;
        assert_eq!(err, Err(RemoteError::Cancelled));
        state.reset();
        let err = request(&state, || client.get("http://127.0.0.1:9/x"), classify_status).await;
        assert!(matches!(err, Err(RemoteError::Offline(_))), "{err:?}");
    }

    #[tokio::test]
    async fn waits_between_requests() {
        let state = RemoteState::default();
        let started = Instant::now();
        state.throttle().await;
        state.throttle().await;
        state.throttle().await;
        assert!(started.elapsed() >= MIN_GAP * 2);
    }
}
