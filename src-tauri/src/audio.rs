//! Audio import: inspects recordings with ffprobe and converts the chosen
//! audio track to 16 kHz mono WAV with ffmpeg, the format whisper.cpp and
//! sherpa-onnx expect. Both tools run as bundled sidecars (LGPL builds).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};

/// File extensions the open dialog offers and drag & drop accepts.
pub const SUPPORTED_EXTENSIONS: &[&str] = &[
    "mp4", "mov", "m4v", "mkv", "webm", "avi", // video
    "m4a", "mp3", "wav", "aac", "flac", "ogg", "opus", // audio
];

/// Where a recording comes from. URLs arrive with #19.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum Location {
    File(PathBuf),
}

/// One input of a transcription: a recording, one of its audio tracks and,
/// for one-track-per-person recordings (#17), the person speaking on it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub location: Location,
    /// Index among the audio streams (0 = first audio track).
    pub track: usize,
    pub speaker: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrack {
    /// Index among the audio streams, as used by `-map 0:a:N`.
    pub index: usize,
    pub codec: Option<String>,
    pub channels: Option<u32>,
    pub sample_rate: Option<u32>,
    pub language: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub duration_seconds: Option<f64>,
    pub has_video: bool,
    pub audio_tracks: Vec<AudioTrack>,
    /// Recording date from the container metadata (ISO 8601), if present.
    pub creation_time: Option<String>,
    /// Last change of the file in milliseconds since 1970, the fallback for
    /// the recording date (#9). Set by `probe`, not by `parse_probe`.
    pub modified_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PreparedAudio {
    pub wav_path: PathBuf,
    pub duration_seconds: Option<f64>,
}

/// Errors as codes; the frontend turns them into sentences (docs/sprache.md).
#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum ImportError {
    #[error("file not found")]
    NotFound,
    #[error("unsupported file type")]
    UnsupportedType,
    #[error("file could not be read as audio or video: {0}")]
    Unreadable(String),
    #[error("file has no audio track")]
    NoAudio,
    #[error("audio track {0} does not exist")]
    NoSuchTrack(usize),
    #[error("conversion failed: {0}")]
    ConversionFailed(String),
    #[error("conversion cancelled")]
    Cancelled,
    #[error("internal error: {0}")]
    Internal(String),
}

impl From<tauri::Error> for ImportError {
    fn from(e: tauri::Error) -> Self {
        ImportError::Internal(e.to_string())
    }
}

impl From<tauri_plugin_shell::Error> for ImportError {
    fn from(e: tauri_plugin_shell::Error) -> Self {
        ImportError::Internal(e.to_string())
    }
}

pub fn has_supported_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| SUPPORTED_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

// ---------------------------------------------------------------------------
// ffprobe output parsing (pure, unit-tested)

#[derive(Deserialize)]
struct RawProbe {
    #[serde(default)]
    streams: Vec<RawStream>,
    format: Option<RawFormat>,
}

#[derive(Deserialize)]
struct RawStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    channels: Option<u32>,
    sample_rate: Option<String>,
    #[serde(default)]
    tags: RawTags,
    #[serde(default)]
    disposition: RawDisposition,
}

#[derive(Deserialize, Default)]
struct RawDisposition {
    #[serde(default)]
    attached_pic: u8,
}

#[derive(Deserialize, Default)]
struct RawTags {
    language: Option<String>,
    title: Option<String>,
    creation_time: Option<String>,
}

#[derive(Deserialize)]
struct RawFormat {
    duration: Option<String>,
    #[serde(default)]
    tags: RawTags,
}

pub fn parse_probe(json: &str) -> Result<ProbeResult, ImportError> {
    let raw: RawProbe =
        serde_json::from_str(json).map_err(|e| ImportError::Unreadable(e.to_string()))?;

    let audio_tracks: Vec<AudioTrack> = raw
        .streams
        .iter()
        .filter(|s| s.codec_type.as_deref() == Some("audio"))
        .enumerate()
        .map(|(index, s)| AudioTrack {
            index,
            codec: s.codec_name.clone(),
            channels: s.channels,
            sample_rate: s.sample_rate.as_deref().and_then(|r| r.parse().ok()),
            // "und" means undetermined; treat it as absent.
            language: s.tags.language.clone().filter(|l| l != "und"),
            title: s.tags.title.clone(),
        })
        .collect();

    // Cover art in audio files shows up as a video stream; it is not video.
    let has_video = raw
        .streams
        .iter()
        .any(|s| s.codec_type.as_deref() == Some("video") && s.disposition.attached_pic == 0);

    let format = raw.format;
    let duration_seconds = format
        .as_ref()
        .and_then(|f| f.duration.as_deref())
        .and_then(|d| d.parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d > 0.0);
    let creation_time = format
        .as_ref()
        .and_then(|f| f.tags.creation_time.clone())
        .or_else(|| {
            raw.streams
                .iter()
                .find_map(|s| s.tags.creation_time.clone())
        });

    if raw.streams.is_empty() {
        return Err(ImportError::Unreadable("no streams".into()));
    }

    Ok(ProbeResult {
        duration_seconds,
        has_video,
        audio_tracks,
        creation_time,
        modified_ms: None,
    })
}

/// Parses one `-progress` line ("out_time_us=1234567") into seconds.
pub fn parse_progress_seconds(line: &str) -> Option<f64> {
    let value = line
        .strip_prefix("out_time_us=")
        .or_else(|| line.strip_prefix("out_time_ms="))?;
    // ffmpeg reports microseconds under both keys.
    value
        .trim()
        .parse::<i64>()
        .ok()
        .filter(|v| *v >= 0)
        .map(|us| us as f64 / 1_000_000.0)
}

// ---------------------------------------------------------------------------
// Running the sidecars

pub fn ffprobe_args(path: &Path) -> Vec<std::ffi::OsString> {
    let mut args: Vec<std::ffi::OsString> = [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
    ]
    .iter()
    .map(Into::into)
    .collect();
    args.push(path.into());
    args
}

/// 16 kHz mono 16-bit WAV from audio track `track`; progress on stdout.
pub fn ffmpeg_args(input: &Path, track: usize, output: &Path) -> Vec<std::ffi::OsString> {
    let mut args: Vec<std::ffi::OsString> = [
        "-hide_banner",
        "-nostdin",
        "-nostats",
        "-loglevel",
        "error",
        "-y",
        "-i",
    ]
    .iter()
    .map(Into::into)
    .collect();
    args.push(input.into());
    for a in [
        "-map",
        &format!("0:a:{track}"),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        "-progress",
        "pipe:1",
    ] {
        args.push(a.into());
    }
    args.push(output.into());
    args
}

pub async fn probe<R: Runtime>(
    app: &AppHandle<R>,
    path: &Path,
) -> Result<ProbeResult, ImportError> {
    if !path.is_file() {
        return Err(ImportError::NotFound);
    }
    if !has_supported_extension(path) {
        return Err(ImportError::UnsupportedType);
    }
    let output = app
        .shell()
        .sidecar("ffprobe")?
        .args(ffprobe_args(path))
        .output()
        .await?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(ImportError::Unreadable(stderr));
    }
    let mut result = parse_probe(&String::from_utf8_lossy(&output.stdout))?;
    if result.audio_tracks.is_empty() {
        return Err(ImportError::NoAudio);
    }
    result.modified_ms = modified_ms(path);
    Ok(result)
}

fn modified_ms(path: &Path) -> Option<f64> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    let since = modified.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(since.as_millis() as f64)
}

/// The running conversion, so it can be cancelled.
#[derive(Default)]
pub struct ImportState {
    child: Mutex<Option<CommandChild>>,
    cancelled: Mutex<bool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    /// 0.0 to 1.0, or None while the total duration is unknown.
    pub ratio: Option<f64>,
    pub seconds: f64,
}

pub const PROGRESS_EVENT: &str = "import://progress";

pub async fn prepare<R: Runtime>(
    app: &AppHandle<R>,
    source: &Source,
) -> Result<PreparedAudio, ImportError> {
    let Location::File(path) = &source.location;
    let info = probe(app, path).await?;
    if source.track >= info.audio_tracks.len() {
        return Err(ImportError::NoSuchTrack(source.track));
    }

    let dir = cache_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| ImportError::Internal(e.to_string()))?;
    let wav_path = dir.join(format!("{}.wav", unique_stem()));

    let (mut rx, child) = app
        .shell()
        .sidecar("ffmpeg")?
        .args(ffmpeg_args(path, source.track, &wav_path))
        .spawn()?;

    let state = app.state::<ImportState>();
    *state.cancelled.lock().expect("lock") = false;
    *state.child.lock().expect("lock") = Some(child);

    let mut stderr = String::new();
    let mut exit_ok = false;
    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stdout(bytes) => {
                for line in String::from_utf8_lossy(&bytes).lines() {
                    if let Some(seconds) = parse_progress_seconds(line) {
                        let ratio = info.duration_seconds.map(|d| (seconds / d).clamp(0.0, 1.0));
                        let _ = app.emit(PROGRESS_EVENT, ProgressEvent { ratio, seconds });
                    }
                }
            }
            CommandEvent::Stderr(bytes) => stderr.push_str(&String::from_utf8_lossy(&bytes)),
            CommandEvent::Terminated(payload) => exit_ok = payload.code == Some(0),
            CommandEvent::Error(e) => stderr.push_str(&e),
            _ => {}
        }
    }
    state.child.lock().expect("lock").take();

    if *state.cancelled.lock().expect("lock") {
        let _ = std::fs::remove_file(&wav_path);
        return Err(ImportError::Cancelled);
    }
    if !exit_ok {
        let _ = std::fs::remove_file(&wav_path);
        return Err(ImportError::ConversionFailed(stderr.trim().to_string()));
    }
    Ok(PreparedAudio {
        wav_path,
        duration_seconds: info.duration_seconds,
    })
}

pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<ImportState>();
    *state.cancelled.lock().expect("lock") = true;
    if let Some(child) = state.child.lock().expect("lock").take() {
        let _ = child.kill();
    }
}

fn cache_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, ImportError> {
    Ok(app.path().app_cache_dir()?.join("audio"))
}

/// Deletes a converted WAV. Only files directly inside the audio cache are
/// touched, so a wrong path from the frontend cannot remove anything else.
pub fn discard<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), ImportError> {
    let dir = cache_dir(app)?;
    if !is_inside(&dir, path) {
        return Err(ImportError::Internal("not a cached audio file".into()));
    }
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(ImportError::Internal(e.to_string()))
        }
        _ => Ok(()),
    }
}

/// Whether the path is a converted WAV in the audio cache.
pub fn is_cached_audio<R: Runtime>(app: &AppHandle<R>, path: &Path) -> bool {
    cache_dir(app).is_ok_and(|dir| is_inside(&dir, path))
}

/// Empties the audio cache, called at start-up.
pub fn clear_cache<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(dir) = cache_dir(app) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

fn is_inside(dir: &Path, path: &Path) -> bool {
    path.parent() == Some(dir)
        && path.extension().is_some_and(|e| e == "wav")
        && path.components().all(|c| {
            matches!(
                c,
                std::path::Component::Normal(_)
                    | std::path::Component::RootDir
                    | std::path::Component::Prefix(_)
            )
        })
}

fn unique_stem() -> String {
    use std::sync::atomic::{AtomicU32, Ordering};
    static COUNTER: AtomicU32 = AtomicU32::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("{nanos:x}-{}", COUNTER.fetch_add(1, Ordering::Relaxed))
}

// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discards_only_wav_files_directly_in_the_cache() {
        let dir = Path::new("/cache/audio");
        assert!(is_inside(dir, Path::new("/cache/audio/abc-0.wav")));
        assert!(!is_inside(dir, Path::new("/cache/audio/../secret.wav")));
        assert!(!is_inside(dir, Path::new("/cache/audio/sub/abc.wav")));
        assert!(!is_inside(dir, Path::new("/cache/audio/notes.md")));
        assert!(!is_inside(dir, Path::new("/Users/me/interview.wav")));
    }

    const VIDEO_TWO_TRACKS: &str = r#"{
      "streams": [
        {"index":0,"codec_type":"video","codec_name":"h264","disposition":{"attached_pic":0}},
        {"index":1,"codec_type":"audio","codec_name":"aac","channels":2,"sample_rate":"48000",
         "tags":{"language":"deu","title":"Raum","creation_time":"2026-12-10T09:30:00.000000Z"}},
        {"index":2,"codec_type":"audio","codec_name":"opus","channels":1,"sample_rate":"48000",
         "tags":{"language":"und"}}
      ],
      "format": {"duration":"2832.900000","tags":{"creation_time":"2026-12-10T09:29:58.000000Z"}}
    }"#;

    #[test]
    fn parses_tracks_duration_and_creation_time() {
        let r = parse_probe(VIDEO_TWO_TRACKS).unwrap();
        assert!(r.has_video);
        assert_eq!(r.duration_seconds, Some(2832.9));
        assert_eq!(
            r.creation_time.as_deref(),
            Some("2026-12-10T09:29:58.000000Z")
        );
        assert_eq!(r.audio_tracks.len(), 2);
        assert_eq!(
            r.audio_tracks[0],
            AudioTrack {
                index: 0,
                codec: Some("aac".into()),
                channels: Some(2),
                sample_rate: Some(48000),
                language: Some("deu".into()),
                title: Some("Raum".into()),
            }
        );
        assert_eq!(r.audio_tracks[1].index, 1);
        assert_eq!(
            r.audio_tracks[1].language, None,
            "'und' is treated as unknown"
        );
    }

    #[test]
    fn cover_art_is_not_video() {
        let json = r#"{"streams":[
          {"codec_type":"audio","codec_name":"mp3"},
          {"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}}
        ],"format":{"duration":"12.5"}}"#;
        let r = parse_probe(json).unwrap();
        assert!(!r.has_video);
        assert_eq!(r.audio_tracks.len(), 1);
    }

    #[test]
    fn video_without_audio_has_no_tracks() {
        let json =
            r#"{"streams":[{"codec_type":"video","codec_name":"vp9"}],"format":{"duration":"3"}}"#;
        let r = parse_probe(json).unwrap();
        assert!(r.audio_tracks.is_empty());
    }

    #[test]
    fn missing_or_invalid_duration_is_none() {
        let json = r#"{"streams":[{"codec_type":"audio"}],"format":{"duration":"N/A"}}"#;
        assert_eq!(parse_probe(json).unwrap().duration_seconds, None);
        let json = r#"{"streams":[{"codec_type":"audio"}]}"#;
        assert_eq!(parse_probe(json).unwrap().duration_seconds, None);
    }

    #[test]
    fn rejects_garbage_and_empty_output() {
        assert!(matches!(
            parse_probe("not json"),
            Err(ImportError::Unreadable(_))
        ));
        assert!(matches!(parse_probe("{}"), Err(ImportError::Unreadable(_))));
    }

    #[test]
    fn parses_progress_lines() {
        assert_eq!(parse_progress_seconds("out_time_us=1500000"), Some(1.5));
        assert_eq!(parse_progress_seconds("out_time_ms=2000000"), Some(2.0));
        assert_eq!(parse_progress_seconds("out_time_us=N/A"), None);
        assert_eq!(parse_progress_seconds("out_time_us=-5"), None);
        assert_eq!(parse_progress_seconds("progress=continue"), None);
    }

    #[test]
    fn checks_extensions_case_insensitively() {
        assert!(has_supported_extension(Path::new("/a/Interview P07.MP4")));
        assert!(has_supported_extension(Path::new("memo.m4a")));
        assert!(!has_supported_extension(Path::new("notes.txt")));
        assert!(!has_supported_extension(Path::new("no-extension")));
    }

    /// Runs the real sidecars against testdata/ (scripts/fetch-ffmpeg.sh and
    /// scripts/fetch-testdata.sh). Skips quietly when they are missing.
    #[test]
    fn sidecars_probe_and_convert_testdata() {
        use std::process::Command;
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let triple = env!("TARGET_TRIPLE");
        let ffprobe = root.join(format!("binaries/ffprobe-{triple}"));
        let ffmpeg = root.join(format!("binaries/ffmpeg-{triple}"));
        let data = root.join("../testdata");
        if !ffprobe.exists() || !data.join("video-with-audio.mp4").exists() {
            eprintln!("skipped: sidecars or testdata missing");
            return;
        }
        let probe = |file: &str| {
            let out = Command::new(&ffprobe)
                .args(ffprobe_args(&data.join(file)))
                .output()
                .unwrap();
            (
                out.status.success(),
                String::from_utf8_lossy(&out.stdout).to_string(),
            )
        };

        let (ok, json) = probe("video-with-audio.mp4");
        assert!(ok);
        let r = parse_probe(&json).unwrap();
        assert!(r.has_video);
        assert_eq!(r.audio_tracks.len(), 1);

        let (ok, json) = probe("video-no-audio.mp4");
        assert!(ok);
        assert!(parse_probe(&json).unwrap().audio_tracks.is_empty());

        let (ok, _) = probe("broken.mp4");
        assert!(!ok, "a broken file makes ffprobe fail");

        let out_dir = std::env::temp_dir().join(format!("tt-test-{}", unique_stem()));
        std::fs::create_dir_all(&out_dir).unwrap();
        let wav = out_dir.join("out.wav");
        let status = Command::new(&ffmpeg)
            .args(ffmpeg_args(&data.join("en-interview-excerpt.wav"), 0, &wav))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
        let (_, json) = {
            let out = Command::new(&ffprobe)
                .args(ffprobe_args(&wav))
                .output()
                .unwrap();
            (
                out.status.success(),
                String::from_utf8_lossy(&out.stdout).to_string(),
            )
        };
        let r = parse_probe(&json).unwrap();
        assert_eq!(r.audio_tracks[0].sample_rate, Some(16000));
        assert_eq!(r.audio_tracks[0].channels, Some(1));
        std::fs::remove_dir_all(out_dir).unwrap();
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&ImportError::NoAudio).unwrap();
        assert_eq!(json, r#"{"code":"noAudio"}"#);
        let json = serde_json::to_string(&ImportError::NoSuchTrack(3)).unwrap();
        assert_eq!(json, r#"{"code":"noSuchTrack","detail":3}"#);
    }

    #[test]
    fn reads_the_modification_time() {
        let path = std::env::temp_dir().join(format!("tt-mtime-{}.wav", unique_stem()));
        std::fs::write(&path, b"x").unwrap();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as f64;
        let ms = modified_ms(&path).unwrap();
        assert!((now - ms).abs() < 60_000.0);
        std::fs::remove_file(&path).unwrap();
        assert_eq!(modified_ms(&path), None);
    }
}
