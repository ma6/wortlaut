//! A passage of the recording as a clip (#103): audio as M4A (AAC), and on
//! macOS video as MP4 with H.264 from Apple's VideoToolbox. Cuts are exact,
//! because the clip is encoded again rather than copied.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;

use crate::audio;

/// A clip is for a slide, not for the whole interview.
pub const MAX_SECONDS: f64 = 30.0 * 60.0;

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum ClipError {
    /// End not after start, or longer than MAX_SECONDS.
    InvalidRange,
    /// The recording is missing or of a type Wortlaut does not read.
    NotFound,
    /// Video clips need VideoToolbox, so only macOS has them.
    VideoUnavailable,
    /// The target must end in .m4a (audio) or .mp4 (video).
    WrongExtension,
    Failed { message: String },
}

impl From<tauri_plugin_shell::Error> for ClipError {
    fn from(e: tauri_plugin_shell::Error) -> Self {
        ClipError::Failed {
            message: e.to_string(),
        }
    }
}

pub fn video_supported() -> bool {
    cfg!(target_os = "macos")
}

/// Checks what the app asked for before ffmpeg runs.
pub fn check(
    recording: &Path,
    start: f64,
    end: f64,
    video: bool,
    output: &Path,
) -> Result<(), ClipError> {
    if !(start.is_finite() && end.is_finite() && start >= 0.0 && end > start)
        || end - start > MAX_SECONDS
    {
        return Err(ClipError::InvalidRange);
    }
    if !recording.is_file() || !audio::has_supported_extension(recording) {
        return Err(ClipError::NotFound);
    }
    if video && !video_supported() {
        return Err(ClipError::VideoUnavailable);
    }
    let ext = output
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if ext.as_deref() != Some(if video { "mp4" } else { "m4a" }) {
        return Err(ClipError::WrongExtension);
    }
    Ok(())
}

/// The ffmpeg arguments: seek before the input (fast and, when encoding,
/// exact), then the first video stream and the first audio track.
pub fn clip_args(
    recording: &Path,
    start: f64,
    end: f64,
    video: bool,
    output: &Path,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = Vec::new();
    let mut push = |items: &[&str]| args.extend(items.iter().map(OsString::from));
    push(&["-hide_banner", "-nostdin", "-nostats", "-loglevel", "error", "-y"]);
    push(&["-ss", &format!("{start:.3}"), "-t", &format!("{:.3}", end - start), "-i"]);
    args.push(recording.into());
    let mut push = |items: &[&str]| args.extend(items.iter().map(OsString::from));
    if video {
        push(&[
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            // H.264 in 4:2:0 needs even sides.
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
            "-c:v",
            "h264_videotoolbox",
            "-q:v",
            "65",
        ]);
    } else {
        push(&["-map", "0:a:0", "-vn"]);
    }
    push(&["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"]);
    args.push(output.into());
    args
}

/// Writes the clip; a half-written file is removed again.
pub async fn save<R: Runtime>(
    app: &AppHandle<R>,
    recording: PathBuf,
    start: f64,
    end: f64,
    video: bool,
    output: PathBuf,
) -> Result<(), ClipError> {
    check(&recording, start, end, video, &output)?;
    let (mut rx, _child) = app
        .shell()
        .sidecar("ffmpeg")?
        .args(clip_args(&recording, start, end, video, &output))
        .spawn()?;
    let mut stderr = String::new();
    let mut ok = false;
    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stderr(bytes) => stderr.push_str(&String::from_utf8_lossy(&bytes)),
            CommandEvent::Error(e) => stderr.push_str(&e),
            CommandEvent::Terminated(payload) => ok = payload.code == Some(0),
            _ => {}
        }
    }
    if !ok {
        let _ = std::fs::remove_file(&output);
        return Err(ClipError::Failed {
            message: stderr.trim().to_string(),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("wortlaut-clip-{}-{name}", std::process::id()))
    }

    #[test]
    fn checks_range_type_and_extension() {
        let rec = temp("rec.m4a");
        std::fs::write(&rec, b"x").unwrap();
        let m4a = Path::new("/tmp/clip.m4a");
        assert_eq!(check(&rec, 1.0, 3.0, false, m4a), Ok(()));
        assert_eq!(check(&rec, 3.0, 3.0, false, m4a), Err(ClipError::InvalidRange));
        assert_eq!(check(&rec, -1.0, 3.0, false, m4a), Err(ClipError::InvalidRange));
        assert_eq!(check(&rec, 0.0, f64::NAN, false, m4a), Err(ClipError::InvalidRange));
        assert_eq!(check(&rec, 0.0, MAX_SECONDS + 1.0, false, m4a), Err(ClipError::InvalidRange));
        assert_eq!(check(&rec, 1.0, 3.0, false, Path::new("/tmp/clip.mp4")), Err(ClipError::WrongExtension));
        assert_eq!(check(Path::new("/nope.m4a"), 1.0, 3.0, false, m4a), Err(ClipError::NotFound));
        let video = check(&rec, 1.0, 3.0, true, Path::new("/tmp/clip.mp4"));
        assert_eq!(video.is_ok(), video_supported());
        std::fs::remove_file(rec).unwrap();
    }

    #[test]
    fn audio_drops_the_video_and_video_keeps_the_sound_if_there_is_any() {
        let audio = clip_args(Path::new("in.mp4"), 1.5, 4.0, false, Path::new("out.m4a"));
        let audio: Vec<_> = audio.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert!(audio.windows(2).any(|w| w == ["-ss", "1.500"]));
        assert!(audio.windows(2).any(|w| w == ["-t", "2.500"]));
        assert!(audio.contains(&"-vn".to_string()));
        let video = clip_args(Path::new("in.mp4"), 1.5, 4.0, true, Path::new("out.mp4"));
        let video: Vec<_> = video.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert!(video.contains(&"0:a:0?".to_string()));
        assert!(video.contains(&"h264_videotoolbox".to_string()));
        assert_eq!(video.last().map(String::as_str), Some("out.mp4"));
    }

    /// Runs the real sidecar against testdata/ (scripts/fetch-ffmpeg.sh and
    /// scripts/fetch-testdata.sh). Skips quietly when they are missing.
    #[test]
    fn sidecar_cuts_exact_clips() {
        use std::process::Command;
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let triple = env!("TARGET_TRIPLE");
        let ffmpeg = root.join(format!("binaries/ffmpeg-{triple}"));
        let ffprobe = root.join(format!("binaries/ffprobe-{triple}"));
        let input = root.join("../testdata/video-with-audio.mp4");
        if !ffmpeg.exists() || !input.exists() {
            eprintln!("skipped: sidecars or testdata missing");
            return;
        }
        let kinds: &[bool] = if video_supported() { &[false, true] } else { &[false] };
        for &video in kinds {
            let out = temp(if video { "out.mp4" } else { "out.m4a" });
            let status = Command::new(&ffmpeg)
                .args(clip_args(&input, 2.0, 4.5, video, &out))
                .status()
                .unwrap();
            assert!(status.success());
            let probe = Command::new(&ffprobe)
                .args(audio::ffprobe_args(&out))
                .output()
                .unwrap();
            let result = audio::parse_probe(&String::from_utf8_lossy(&probe.stdout)).unwrap();
            let duration = result.duration_seconds.unwrap();
            assert!((duration - 2.5).abs() < 0.1, "{duration}");
            assert_eq!(result.has_video, video);
            assert_eq!(result.audio_tracks.len(), 1);
            std::fs::remove_file(out).unwrap();
        }
    }
}
