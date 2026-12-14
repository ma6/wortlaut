// Transcript files on disk: atomic saving with a check against changes made
// elsewhere, the interim state before the first save, and speaker samples.
// #24 (editing in the app) extends this module.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Runtime};

use crate::{audio, transcribe};

/// Longest speaker sample, in seconds.
pub const SAMPLE_SECONDS: f64 = 8.0;
const SAMPLE_RATE: u32 = 16_000;

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum DocumentError {
    /// The file differs from what this app last wrote or read.
    #[error("the file was changed elsewhere")]
    ChangedOnDisk,
    #[error("not allowed: {0}")]
    NotAllowed(String),
    #[error("{0}")]
    Io(String),
}

impl From<std::io::Error> for DocumentError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e.to_string())
    }
}

impl From<tauri::Error> for DocumentError {
    fn from(e: tauri::Error) -> Self {
        Self::Io(e.to_string())
    }
}

pub fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// Writes a transcript atomically (temporary file next to it, then rename)
/// and returns the SHA-256 of what was written. With `expected_hash`, the
/// file on disk must still be the one with that hash.
pub fn write_transcript(
    path: &Path,
    content: &str,
    expected_hash: Option<&str>,
) -> Result<String, DocumentError> {
    if path.extension().and_then(|e| e.to_str()) != Some("md") {
        return Err(DocumentError::NotAllowed(
            "transcripts are .md files".into(),
        ));
    }
    if let Some(expected) = expected_hash {
        match std::fs::read(path) {
            Ok(current) if hash(&current) != expected => return Err(DocumentError::ChangedOnDisk),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(DocumentError::ChangedOnDisk);
            }
            Err(e) => return Err(e.into()),
            Ok(_) => {}
        }
    }

    let dir = path
        .parent()
        .ok_or_else(|| DocumentError::NotAllowed("no folder".into()))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let tmp = dir.join(format!(".{name}.wortlaut-{}", std::process::id()));
    let result = (|| {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&tmp, path)
    })();
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(hash(content.as_bytes()))
}

// --- Interim state -------------------------------------------------------------

fn interim_path<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<PathBuf, DocumentError> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(DocumentError::NotAllowed("invalid id".into()));
    }
    let dir = app.path().app_cache_dir()?.join("transcripts");
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(format!("{id}.transcript.json")))
}

/// Keeps the result until the first save, with word timing (#15 uses it).
pub fn save_interim<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    json: &str,
) -> Result<(), DocumentError> {
    std::fs::write(interim_path(app, id)?, json)?;
    Ok(())
}

pub fn discard_interim<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<(), DocumentError> {
    match std::fs::remove_file(interim_path(app, id)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

// --- Speaker samples -------------------------------------------------------------

/// A short WAV (at most SAMPLE_SECONDS) from the converted recording.
pub fn speaker_sample<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: &Path,
    start: f64,
    end: f64,
) -> Result<Vec<u8>, DocumentError> {
    if !audio::is_cached_audio(app, wav_path) {
        return Err(DocumentError::NotAllowed("not a cached audio file".into()));
    }
    let samples = transcribe::read_wav(wav_path).map_err(|e| DocumentError::Io(e.to_string()))?;
    clip(&samples, start, end)
}

/// Cuts start..end (at most SAMPLE_SECONDS) and encodes it as 16-bit WAV.
pub fn clip(samples: &[f32], start: f64, end: f64) -> Result<Vec<u8>, DocumentError> {
    let rate = f64::from(SAMPLE_RATE);
    let end = end.min(start + SAMPLE_SECONDS);
    let from = ((start.max(0.0) * rate) as usize).min(samples.len());
    let to = ((end.max(0.0) * rate) as usize).clamp(from, samples.len());

    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut bytes = std::io::Cursor::new(Vec::new());
    let io = |e: hound::Error| DocumentError::Io(e.to_string());
    let mut writer = hound::WavWriter::new(&mut bytes, spec).map_err(io)?;
    for s in &samples[from..to] {
        writer
            .write_sample((s.clamp(-1.0, 1.0) * 32767.0) as i16)
            .map_err(io)?;
    }
    writer.finalize().map_err(io)?;
    Ok(bytes.into_inner())
}

// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wortlaut-doc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_atomically_and_returns_the_hash() {
        let dir = temp_dir("write");
        let path = dir.join("P07.md");
        let first = write_transcript(&path, "Hallo\n", None).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "Hallo\n");
        assert_eq!(first, hash(b"Hallo\n"));
        // Saving again with the right hash works, no temporary files remain.
        let second = write_transcript(&path, "Hallo Welt\n", Some(&first)).unwrap();
        assert_ne!(first, second);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn refuses_to_overwrite_changes_made_elsewhere() {
        let dir = temp_dir("conflict");
        let path = dir.join("P07.md");
        let saved = write_transcript(&path, "Hallo\n", None).unwrap();
        std::fs::write(&path, "Von Hand geändert\n").unwrap();
        assert_eq!(
            write_transcript(&path, "Neu\n", Some(&saved)),
            Err(DocumentError::ChangedOnDisk)
        );
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "Von Hand geändert\n"
        );
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            write_transcript(&path, "Neu\n", Some(&saved)),
            Err(DocumentError::ChangedOnDisk)
        );
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn only_writes_markdown_files() {
        let dir = temp_dir("ext");
        assert!(matches!(
            write_transcript(&dir.join("notes.txt"), "x", None),
            Err(DocumentError::NotAllowed(_))
        ));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn clips_at_most_eight_seconds() {
        let samples = vec![0.5f32; 16_000 * 20];
        let wav = clip(&samples, 2.0, 15.0).unwrap();
        let reader = hound::WavReader::new(std::io::Cursor::new(&wav)).unwrap();
        assert_eq!(reader.spec().sample_rate, 16_000);
        assert_eq!(reader.len(), 16_000 * 8);

        // Past the end: only what exists.
        let wav = clip(&samples, 18.0, 25.0).unwrap();
        assert_eq!(
            hound::WavReader::new(std::io::Cursor::new(&wav))
                .unwrap()
                .len(),
            16_000 * 2
        );
        let wav = clip(&samples, 30.0, 31.0).unwrap();
        assert_eq!(
            hound::WavReader::new(std::io::Cursor::new(&wav))
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&DocumentError::ChangedOnDisk).unwrap();
        assert_eq!(json, r#"{"code":"changedOnDisk"}"#);
    }
}
