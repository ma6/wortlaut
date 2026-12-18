//! Videos from a link (#19). yt-dlp is not bundled: YouTube changes often and
//! yt-dlp follows with frequent releases. It is downloaded on request from
//! the official release, checked against the release's SHA2-256SUMS, and
//! kept in `<app data>/tools`. Only the audio is downloaded, into the cache;
//! no user configuration and no cookies are used.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::io::AsyncWriteExt;

const RELEASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
pub const INSTALL_EVENT: &str = "ytdlp://progress";
pub const PROGRESS_EVENT: &str = "link://progress";
/// Marks our lines in yt-dlp's output.
const TAG_PROGRESS: &str = "[wortlaut-progress]";
const TAG_RESULT: &str = "[wortlaut-result]";

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum LinkError {
    #[error("yt-dlp is not installed")]
    ToolMissing,
    #[error("not a web address")]
    InvalidUrl,
    #[error("unsupported site or address: {0}")]
    Unsupported(String),
    #[error("protected by DRM")]
    Drm,
    #[error("needs a login: {0}")]
    LoginRequired(String),
    #[error("network: {0}")]
    Network(String),
    #[error("already running")]
    AlreadyRunning,
    #[error("cancelled")]
    Cancelled,
    #[error("checksum does not match")]
    ChecksumMismatch,
    #[error("failed: {0}")]
    Failed(String),
}

impl From<std::io::Error> for LinkError {
    fn from(e: std::io::Error) -> Self {
        Self::Failed(e.to_string())
    }
}

impl From<tauri::Error> for LinkError {
    fn from(e: tauri::Error) -> Self {
        Self::Failed(e.to_string())
    }
}

#[derive(Default)]
pub struct LinkState {
    /// The running yt-dlp, to stop it.
    child: Arc<Mutex<Option<Child>>>,
    cancelled: Arc<Mutex<bool>>,
    installing: Mutex<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub installed: bool,
    pub version: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkProgress {
    pub ratio: Option<f64>,
}

/// What came from the link: the audio file and what is said about it.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Fetched {
    pub path: String,
    pub url: String,
    pub title: Option<String>,
    pub channel: Option<String>,
    /// "2025-09-25", from the upload date.
    pub upload_date: Option<String>,
}

/// The release file for this platform.
pub fn asset_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "yt-dlp_macos"
    } else if cfg!(target_os = "windows") {
        "yt-dlp.exe"
    } else if cfg!(target_arch = "aarch64") {
        "yt-dlp_linux_aarch64"
    } else {
        "yt-dlp_linux"
    }
}

pub fn tool_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, LinkError> {
    let name = if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    };
    Ok(app.path().app_data_dir()?.join("tools").join(name))
}

pub fn status<R: Runtime>(app: &AppHandle<R>) -> Result<ToolStatus, LinkError> {
    let path = tool_path(app)?;
    if !path.is_file() {
        return Ok(ToolStatus {
            installed: false,
            version: None,
        });
    }
    Ok(ToolStatus {
        installed: true,
        version: known_version(&path, &version_path(&path)),
    })
}

/// Next to yt-dlp, written at install: starting yt-dlp takes seconds (#86).
fn version_path(tool: &Path) -> PathBuf {
    tool.with_extension("version")
}

/// The remembered version; asks yt-dlp once if there is none (installed
/// before 0.7.1) and remembers the answer.
fn known_version(tool: &Path, file: &Path) -> Option<String> {
    if let Some(v) = std::fs::read_to_string(file)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
    {
        return Some(v);
    }
    let version = query_version(tool)?;
    let _ = std::fs::write(file, &version);
    Some(version)
}

fn query_version(tool: &Path) -> Option<String> {
    Command::new(tool)
        .arg("--version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|v| !v.is_empty())
}

/// The checksum of `asset` in a SHA2-256SUMS file ("<hex>  <name>").
pub fn checksum_for(sums: &str, asset: &str) -> Option<String> {
    sums.lines().find_map(|line| {
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next()?.trim_start_matches('*');
        (name == asset && hash.len() == 64).then(|| hash.to_lowercase())
    })
}

/// Downloads the latest yt-dlp, or replaces an older one.
pub async fn install<R: Runtime>(app: &AppHandle<R>) -> Result<ToolStatus, LinkError> {
    {
        let state = app.state::<LinkState>();
        let mut installing = state.installing.lock().expect("lock");
        if *installing {
            return Err(LinkError::AlreadyRunning);
        }
        *installing = true;
    }
    let result = download_tool(app).await;
    *app.state::<LinkState>().installing.lock().expect("lock") = false;
    result?;
    let path = tool_path(app)?;
    let version = tauri::async_runtime::spawn_blocking(move || {
        let file = version_path(&path);
        let _ = std::fs::remove_file(&file);
        known_version(&path, &file)
    })
    .await
    .map_err(|e| LinkError::Failed(e.to_string()))?;
    Ok(ToolStatus {
        installed: true,
        version,
    })
}

async fn download_tool<R: Runtime>(app: &AppHandle<R>) -> Result<(), LinkError> {
    let network = |e: reqwest::Error| LinkError::Network(e.to_string());
    let client = reqwest::Client::builder()
        .user_agent(concat!("Wortlaut/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(network)?;

    let asset = asset_name();
    let sums = client
        .get(format!("{RELEASE}/SHA2-256SUMS"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(network)?
        .text()
        .await
        .map_err(network)?;
    let expected = checksum_for(&sums, asset)
        .ok_or_else(|| LinkError::Failed(format!("{asset} missing in SHA2-256SUMS")))?;

    let response = client
        .get(format!("{RELEASE}/{asset}"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(network)?;
    let total = response.content_length();

    let path = tool_path(app)?;
    let dir = path.parent().expect("tool path has a parent");
    std::fs::create_dir_all(dir)?;
    let part = path.with_extension("part");
    let mut file = tokio::fs::File::create(&part).await?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(network)?;
        hasher.update(&chunk);
        file.write_all(&chunk).await?;
        received += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = Instant::now();
            let _ = app.emit(
                INSTALL_EVENT,
                InstallProgress {
                    received_bytes: received,
                    total_bytes: total,
                },
            );
        }
    }
    file.flush().await?;
    file.sync_all().await?;
    drop(file);

    if hex::encode(hasher.finalize()) != expected {
        let _ = std::fs::remove_file(&part);
        return Err(LinkError::ChecksumMismatch);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&part, &path)?;
    let _ = app.emit(
        INSTALL_EVENT,
        InstallProgress {
            received_bytes: 0,
            total_bytes: None,
        },
    );
    Ok(())
}

pub fn remove<R: Runtime>(app: &AppHandle<R>) -> Result<(), LinkError> {
    let path = tool_path(app)?;
    match std::fs::remove_file(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    let _ = std::fs::remove_file(version_path(&path));
    // Every window refreshes its status.
    let _ = app.emit(
        INSTALL_EVENT,
        InstallProgress {
            received_bytes: 0,
            total_bytes: None,
        },
    );
    Ok(())
}

/// Only http and https addresses, one line, no option-like start.
pub fn valid_url(url: &str) -> bool {
    let url = url.trim();
    (url.starts_with("https://") || url.starts_with("http://"))
        && url.len() > "https://".len()
        && url.len() <= 2048
        && !url.chars().any(char::is_whitespace)
}

fn links_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, LinkError> {
    Ok(app.path().app_cache_dir()?.join("links"))
}

/// The arguments for yt-dlp; the URL comes last, after `--`.
pub fn fetch_args(output: &Path, ffmpeg_dir: Option<&Path>, url: &str) -> Vec<std::ffi::OsString> {
    let mut args: Vec<std::ffi::OsString> = [
        "--ignore-config",
        "--no-cookies",
        "--no-cookies-from-browser",
        "--no-playlist",
        "--no-mtime",
        "--no-simulate",
        // Fixups call ffmpeg with options the slim LGPL build lacks; the
        // import converts the audio with it anyway.
        "--fixup",
        "never",
        "--progress",
        "--newline",
        "-f",
        // m4a first: WebKit plays it, so "Keep audio" works with playback.
        "bestaudio[ext=m4a]/bestaudio/best",
        "--progress-template",
        &format!(
            "download:{TAG_PROGRESS} %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s"
        ),
        "--print",
        &format!(
            "after_move:{TAG_RESULT} %(.{{filepath,webpage_url,title,channel,uploader,upload_date}})j"
        ),
    ]
    .iter()
    .map(Into::into)
    .collect();
    if let Some(dir) = ffmpeg_dir {
        args.push("--ffmpeg-location".into());
        args.push(dir.into());
    }
    args.push("-o".into());
    args.push(output.join("audio.%(ext)s").into());
    args.push("--".into());
    args.push(url.trim().into());
    args
}

/// "123 456" → 0.27; unknown totals give None.
pub fn parse_progress(line: &str) -> Option<Option<f64>> {
    let rest = line.trim().strip_prefix(TAG_PROGRESS)?.trim();
    let mut parts = rest.split_whitespace();
    let done: f64 = parts.next()?.parse().ok()?;
    let total = parts.next().and_then(|t| t.parse::<f64>().ok());
    Some(
        total
            .filter(|t| *t > 0.0)
            .map(|t| (done / t).clamp(0.0, 1.0)),
    )
}

#[derive(Deserialize)]
struct Printed {
    filepath: Option<String>,
    webpage_url: Option<String>,
    title: Option<String>,
    channel: Option<String>,
    uploader: Option<String>,
    upload_date: Option<String>,
}

pub fn parse_result(line: &str, url: &str) -> Option<Fetched> {
    let json = line.trim().strip_prefix(TAG_RESULT)?.trim();
    let p: Printed = serde_json::from_str(json).ok()?;
    let upload_date = p
        .upload_date
        .filter(|d| d.len() == 8 && d.bytes().all(|b| b.is_ascii_digit()));
    Some(Fetched {
        path: p.filepath?,
        url: p.webpage_url.unwrap_or_else(|| url.trim().to_string()),
        title: p.title.filter(|t| !t.trim().is_empty()),
        channel: p.channel.or(p.uploader).filter(|c| !c.trim().is_empty()),
        upload_date: upload_date.map(|d| format!("{}-{}-{}", &d[..4], &d[4..6], &d[6..])),
    })
}

/// The last "ERROR:" line of yt-dlp as an error code.
pub fn classify(stderr: &str) -> LinkError {
    let line = stderr
        .lines()
        .rev()
        .find(|l| l.contains("ERROR:"))
        .unwrap_or_else(|| stderr.lines().last().unwrap_or(""))
        .trim()
        .to_string();
    let lower = line.to_lowercase();
    if lower.contains("drm") {
        LinkError::Drm
    } else if [
        "sign in",
        "login",
        "log in",
        "private video",
        "members-only",
        "confirm your age",
        "authentication",
        "cookies",
    ]
    .iter()
    .any(|k| lower.contains(k))
    {
        LinkError::LoginRequired(line)
    } else if lower.contains("unsupported url") || lower.contains("is not a valid url") {
        LinkError::Unsupported(line)
    } else if [
        "unable to download webpage",
        "failed to resolve",
        "timed out",
        "getaddrinfo",
        "connection",
        "network is unreachable",
        "http error 5",
    ]
    .iter()
    .any(|k| lower.contains(k))
    {
        LinkError::Network(line)
    } else {
        LinkError::Failed(line)
    }
}

/// The folder of the bundled ffmpeg and ffprobe (next to the app binary).
fn ffmpeg_dir() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    dir.join(if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    })
    .is_file()
    .then_some(dir)
}

type Pipes = (
    Option<std::process::ChildStdout>,
    Option<std::process::ChildStderr>,
);

/// Starts yt-dlp and keeps it in the state, so it can be stopped.
fn start(
    slot: &Mutex<Option<Child>>,
    tool: &Path,
    args: Vec<std::ffi::OsString>,
) -> Result<Pipes, LinkError> {
    let mut slot = slot.lock().expect("lock");
    if slot.is_some() {
        return Err(LinkError::AlreadyRunning);
    }
    let mut child = Command::new(tool)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let pipes = (child.stdout.take(), child.stderr.take());
    *slot = Some(child);
    Ok(pipes)
}

/// Downloads the audio of `url` into the cache. Emits `link://progress`.
pub async fn fetch<R: Runtime>(app: &AppHandle<R>, url: String) -> Result<Fetched, LinkError> {
    if !valid_url(&url) {
        return Err(LinkError::InvalidUrl);
    }
    let tool = tool_path(app)?;
    if !tool.is_file() {
        return Err(LinkError::ToolMissing);
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let dir = links_dir(app)?.join(format!("{stamp}"));
    std::fs::create_dir_all(&dir)?;

    let (slot, cancelled) = {
        let state = app.state::<LinkState>();
        (state.child.clone(), state.cancelled.clone())
    };
    *cancelled.lock().expect("lock") = false;
    let (stdout, stderr) = match start(
        &slot,
        &tool,
        fetch_args(&dir, ffmpeg_dir().as_deref(), &url),
    ) {
        Ok(pipes) => pipes,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(e);
        }
    };

    let emitter = app.clone();
    let link = url.clone();
    let waiting = slot.clone();
    let (status, fetched, errors) = tauri::async_runtime::spawn_blocking(move || {
        let errors = std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut e) = stderr {
                let _ = e.read_to_string(&mut text);
            }
            text
        });
        let mut fetched = None;
        // yt-dlp reports every few kilobytes; pass on whole percents only.
        let mut last = -1i64;
        if let Some(out) = stdout {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(ratio) = parse_progress(&line) {
                    let percent = ratio.map_or(-2, |r| (r * 100.0) as i64);
                    if percent != last {
                        last = percent;
                        let _ = emitter.emit(PROGRESS_EVENT, LinkProgress { ratio });
                    }
                } else if let Some(f) = parse_result(&line, &link) {
                    fetched = Some(f);
                }
            }
        }
        let status = waiting.lock().expect("lock").take().map(|mut c| c.wait());
        (status, fetched, errors.join().unwrap_or_default())
    })
    .await
    .map_err(|e| LinkError::Failed(e.to_string()))?;

    let outcome = if *cancelled.lock().expect("lock") {
        Err(LinkError::Cancelled)
    } else {
        match (status, fetched) {
            (Some(Ok(s)), Some(f)) if s.success() && Path::new(&f.path).is_file() => Ok(f),
            _ => Err(classify(&errors)),
        }
    };
    if outcome.is_err() {
        let _ = std::fs::remove_dir_all(&dir);
    }
    outcome
}

pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<LinkState>();
    *state.cancelled.lock().expect("lock") = true;
    if let Some(child) = state.child.lock().expect("lock").as_mut() {
        let _ = child.kill();
    }
}

/// Deletes a downloaded file with its folder; only inside the links cache.
pub fn discard<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), LinkError> {
    let root = links_dir(app)?;
    let folder = path.parent().filter(|f| f.parent() == Some(root.as_path()));
    let safe = path.components().all(|c| {
        matches!(
            c,
            std::path::Component::Normal(_)
                | std::path::Component::RootDir
                | std::path::Component::Prefix(_)
        )
    });
    match folder {
        Some(folder) if safe => match std::fs::remove_dir_all(folder) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        },
        _ => Err(LinkError::Failed("not a downloaded file".into())),
    }
}

/// Copies a downloaded file next to a transcript as `<stem>.<ext>`, never
/// replacing a file ("P07 2.m4a" …). Returns the new path.
pub fn keep(downloaded: &Path, md_path: &Path) -> Result<PathBuf, LinkError> {
    let ext = downloaded
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("m4a");
    let dir = md_path
        .parent()
        .ok_or_else(|| LinkError::Failed("no folder".into()))?;
    let stem = md_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("audio");
    let target = (1..1000)
        .map(|i| {
            if i == 1 {
                dir.join(format!("{stem}.{ext}"))
            } else {
                dir.join(format!("{stem} {i}.{ext}"))
            }
        })
        .find(|p| !p.exists())
        .ok_or_else(|| LinkError::Failed("no free file name".into()))?;
    std::fs::copy(downloaded, &target)?;
    Ok(target)
}

/// Removes downloads left from an earlier session.
pub fn clear_cache<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(dir) = links_dir(app) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn remembers_the_version_and_asks_only_once() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("wortlaut-ytdlp-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let tool = dir.join("yt-dlp");
        let count = dir.join("count");
        std::fs::write(
            &tool,
            format!("#!/bin/sh\necho x >> '{}'\necho 2026.12.12\n", count.display()),
        )
        .unwrap();
        std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
        let file = version_path(&tool);
        assert_eq!(file, dir.join("yt-dlp.version"));

        assert_eq!(known_version(&tool, &file).as_deref(), Some("2026.12.12"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "2026.12.12");
        assert_eq!(known_version(&tool, &file).as_deref(), Some("2026.12.12"));
        assert_eq!(std::fs::read_to_string(&count).unwrap().lines().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn asset_matches_the_platform() {
        #[cfg(target_os = "macos")]
        assert_eq!(asset_name(), "yt-dlp_macos");
    }

    #[test]
    fn reads_the_checksum_of_the_asset() {
        let sums = format!(
            "{a}  yt-dlp\n{b}  yt-dlp_macos\n{c} *yt-dlp.exe\n",
            a = "1".repeat(64),
            b = "AB".repeat(32),
            c = "3".repeat(64)
        );
        assert_eq!(checksum_for(&sums, "yt-dlp_macos"), Some("ab".repeat(32)));
        assert_eq!(checksum_for(&sums, "yt-dlp.exe"), Some("3".repeat(64)));
        assert_eq!(checksum_for(&sums, "yt-dlp_linux"), None);
    }

    #[test]
    fn accepts_only_web_addresses() {
        assert!(valid_url("https://www.youtube.com/watch?v=k4715CJ0Ii8"));
        assert!(valid_url(" http://example.org/v "));
        assert!(!valid_url("--exec rm"));
        assert!(!valid_url("file:///etc/passwd"));
        assert!(!valid_url("https://a b"));
        assert!(!valid_url("https://"));
    }

    #[test]
    fn the_url_comes_last_after_a_separator() {
        let args = fetch_args(Path::new("/c/links/1"), None, "https://x.org/v");
        let n = args.len();
        assert_eq!(args[n - 2], "--");
        assert_eq!(args[n - 1], "https://x.org/v");
        assert!(args.iter().any(|a| a == "--ignore-config"));
        assert!(args.iter().any(|a| a == "--no-cookies"));
        assert!(args.windows(2).any(|w| w[0] == "--fixup" && w[1] == "never"));
    }

    #[test]
    fn reads_progress_and_result() {
        assert_eq!(
            parse_progress("[wortlaut-progress] 50 200"),
            Some(Some(0.25))
        );
        assert_eq!(parse_progress("[wortlaut-progress] 50 NA"), Some(None));
        assert_eq!(parse_progress("[download] 5%"), None);
        let line = r#"[wortlaut-result] {"filepath": "/c/a.m4a", "webpage_url": "https://y/v", "title": "Talk", "channel": null, "uploader": "Chan", "upload_date": "20250925"}"#;
        assert_eq!(
            parse_result(line, "https://y/v?x"),
            Some(Fetched {
                path: "/c/a.m4a".into(),
                url: "https://y/v".into(),
                title: Some("Talk".into()),
                channel: Some("Chan".into()),
                upload_date: Some("2025-09-25".into()),
            })
        );
    }

    #[test]
    fn sorts_errors() {
        assert_eq!(
            classify("WARNING: x\nERROR: [youtube] abc: This video is DRM protected"),
            LinkError::Drm
        );
        assert!(matches!(
            classify("ERROR: [youtube] abc: Sign in to confirm your age"),
            LinkError::LoginRequired(_)
        ));
        assert!(matches!(
            classify("ERROR: Unsupported URL: https://x.org"),
            LinkError::Unsupported(_)
        ));
        assert!(matches!(
            classify(
                "ERROR: Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided>"
            ),
            LinkError::Network(_)
        ));
        assert!(matches!(
            classify("ERROR: something else"),
            LinkError::Failed(_)
        ));
    }

    #[test]
    fn keeps_audio_next_to_the_transcript_without_replacing() {
        let root = std::env::temp_dir().join(format!("wortlaut-keep-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let downloaded = root.join("audio.m4a");
        std::fs::write(&downloaded, b"a").unwrap();
        let md = root.join("Talk.md");
        assert_eq!(keep(&downloaded, &md).unwrap(), root.join("Talk.m4a"));
        assert_eq!(keep(&downloaded, &md).unwrap(), root.join("Talk 2.m4a"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
