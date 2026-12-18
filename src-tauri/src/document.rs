// Transcript files on disk: reading, atomic saving with a check against
// changes made elsewhere, watching the open file, the interim state before
// the first save, and speaker samples.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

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
    #[error("the file does not exist")]
    NotFound,
    #[error("the file is too large")]
    TooLarge,
    #[error("not allowed: {0}")]
    NotAllowed(String),
    #[error("{0}")]
    Io(String),
}

impl From<std::io::Error> for DocumentError {
    fn from(e: std::io::Error) -> Self {
        if e.kind() == std::io::ErrorKind::NotFound {
            Self::NotFound
        } else {
            Self::Io(e.to_string())
        }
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

/// Largest transcript the editor opens; a long interview is well below 1 MB.
const MAX_TRANSCRIPT_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Serialize, PartialEq)]
pub struct Loaded {
    pub content: String,
    pub hash: String,
}

fn extension_of(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
}

fn ensure_markdown(path: &Path) -> Result<(), DocumentError> {
    if extension_of(path).as_deref() == Some("md") {
        Ok(())
    } else {
        Err(DocumentError::NotAllowed(
            "transcripts are .md files".into(),
        ))
    }
}

/// Subtitles and plain text exported from a transcript (#15).
pub const EXPORT_EXTENSIONS: [&str; 3] = ["srt", "vtt", "txt"];

/// Writes an export (SRT, WebVTT, TXT) atomically, like a transcript.
pub fn write_export(path: &Path, content: &str) -> Result<(), DocumentError> {
    match extension_of(path) {
        Some(ext) if EXPORT_EXTENSIONS.contains(&ext.as_str()) => {}
        _ => return Err(DocumentError::NotAllowed("exports are .srt, .vtt or .txt files".into())),
    }
    write_atomically(path, content)
}

/// Reads a transcript with its SHA-256. Reading never changes the file.
pub fn read_transcript(path: &Path) -> Result<Loaded, DocumentError> {
    ensure_markdown(path)?;
    if std::fs::metadata(path)?.len() > MAX_TRANSCRIPT_BYTES {
        return Err(DocumentError::TooLarge);
    }
    let bytes = std::fs::read(path)?;
    let hash = hash(&bytes);
    let content =
        String::from_utf8(bytes).map_err(|_| DocumentError::NotAllowed("not UTF-8 text".into()))?;
    Ok(Loaded { content, hash })
}

/// Writes a transcript atomically (temporary file next to it, then rename)
/// and returns the SHA-256 of what was written. With `expected_hash`, the
/// file on disk must still be the one with that hash.
pub fn write_transcript(
    path: &Path,
    content: &str,
    expected_hash: Option<&str>,
) -> Result<String, DocumentError> {
    ensure_markdown(path)?;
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

    write_atomically(path, content)?;
    Ok(hash(content.as_bytes()))
}

/// A temporary file next to the target, then rename.
fn write_atomically(path: &Path, content: &str) -> Result<(), DocumentError> {
    if path.parent().is_none() {
        return Err(DocumentError::NotAllowed("no folder".into()));
    }
    Ok(write_atomic(path, content.as_bytes())?)
}

/// Writes through a temporary file next to `path`, then renames it over.
/// The name counts up, so two writes at the same time never share one (#86).
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let dir = path.parent().unwrap_or(Path::new("."));
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(".{name}.wortlaut-{}-{n}", std::process::id()));
    let result = (|| {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        std::fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

// --- Watching the open file ----------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    /// Written or replaced (editors save by renaming a temporary file).
    Changed,
    /// Deleted, or moved away.
    Removed,
}

type Debouncer = notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>;

/// The watcher for the file open in the editor; at most one.
#[derive(Default)]
pub struct WatchState(Mutex<Option<(PathBuf, Debouncer)>>);

/// Watches the file's folder, because saving elsewhere usually replaces the
/// file instead of writing into it, and a watch on the file itself would end.
pub fn start_watch(
    path: &Path,
    on_change: impl Fn(Change) + Send + 'static,
) -> Result<Debouncer, DocumentError> {
    let dir = path
        .parent()
        .ok_or_else(|| DocumentError::NotAllowed("no folder".into()))?
        .canonicalize()?;
    let name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    let target = dir.join(&name);
    let io = |e: notify::Error| DocumentError::Io(e.to_string());
    let mut debouncer = notify_debouncer_mini::new_debouncer(
        Duration::from_millis(250),
        move |result: notify_debouncer_mini::DebounceEventResult| {
            // A rescan means events were lost: check the file in any case.
            let hit = match result {
                Ok(notify_debouncer_mini::DebouncedEventBatch::Events(events)) => {
                    events.iter().any(|e| {
                        // Paths from FSEvents may differ in form (/var vs /private/var).
                        e.path.file_name() == Some(name.as_os_str())
                            && e.path
                                .parent()
                                .and_then(|p| p.canonicalize().ok())
                                .as_deref()
                                == Some(dir.as_path())
                    })
                }
                Ok(_) => true,
                Err(_) => false,
            };
            if hit {
                on_change(if target.exists() {
                    Change::Changed
                } else {
                    Change::Removed
                });
            }
        },
    )
    .map_err(io)?;
    debouncer
        .watcher()
        .watch(
            path.parent().unwrap_or(Path::new(".")),
            notify::RecursiveMode::NonRecursive,
        )
        .map_err(io)?;
    Ok(debouncer)
}

#[derive(Clone, Serialize)]
struct ChangeEvent {
    path: String,
}

/// Watches the open transcript and reports `document://changed` or
/// `document://removed` to the main window. Replaces an earlier watch.
pub fn watch<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), DocumentError> {
    use tauri::Emitter;
    ensure_markdown(path)?;
    let state = app.state::<WatchState>();
    let mut current = state.0.lock().unwrap_or_else(|e| e.into_inner());
    *current = None;
    let handle = app.clone();
    let payload = ChangeEvent {
        path: path.to_string_lossy().into_owned(),
    };
    let debouncer = start_watch(path, move |change| {
        let event = match change {
            Change::Changed => "document://changed",
            Change::Removed => "document://removed",
        };
        let _ = handle.emit_to("main", event, payload.clone());
    })?;
    *current = Some((path.to_path_buf(), debouncer));
    Ok(())
}

/// Stops watching `path`; a watch on another file (opened meanwhile) stays.
pub fn unwatch<R: Runtime>(app: &AppHandle<R>, path: &Path) {
    let state = app.state::<WatchState>();
    let mut current = state.0.lock().unwrap_or_else(|e| e.into_inner());
    if current.as_ref().is_some_and(|(watched, _)| watched == path) {
        *current = None;
    }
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
    write_atomic(&interim_path(app, id)?, json.as_bytes())?;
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

    #[test]
    fn writes_at_the_same_time_without_mixing() {
        let dir = temp_dir("parallel");
        let path = dir.join("a.json");
        let a = "a".repeat(200_000);
        let b = "b".repeat(200_000);
        std::thread::scope(|s| {
            for _ in 0..4 {
                s.spawn(|| write_atomic(&path, a.as_bytes()).unwrap());
                s.spawn(|| write_atomic(&path, b.as_bytes()).unwrap());
            }
        });
        let written = std::fs::read_to_string(&path).unwrap();
        assert!(written == a || written == b);
        let left: Vec<_> = std::fs::read_dir(&dir).unwrap().collect();
        assert_eq!(left.len(), 1, "no temporary files left");
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wortlaut-doc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_exports_only_as_subtitles_or_text() {
        let dir = std::env::temp_dir().join(format!("tt-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["a.srt", "a.VTT", "a.txt"] {
            write_export(&dir.join(name), "x").unwrap();
            assert_eq!(std::fs::read_to_string(dir.join(name)).unwrap(), "x");
        }
        for name in ["a.md", "a.sh", "a"] {
            assert!(matches!(
                write_export(&dir.join(name), "x"),
                Err(DocumentError::NotAllowed(_))
            ));
        }
        std::fs::remove_dir_all(&dir).unwrap();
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
    fn reads_with_hash_and_checks_the_file() {
        let dir = temp_dir("read");
        let path = dir.join("P07.md");
        std::fs::write(&path, "Hallo\n").unwrap();
        let loaded = read_transcript(&path).unwrap();
        assert_eq!(
            loaded,
            Loaded {
                content: "Hallo\n".into(),
                hash: hash(b"Hallo\n")
            }
        );
        assert_eq!(
            read_transcript(&dir.join("missing.md")),
            Err(DocumentError::NotFound)
        );
        assert!(matches!(
            read_transcript(&dir.join("notes.txt")),
            Err(DocumentError::NotAllowed(_))
        ));
        std::fs::write(dir.join("binary.md"), [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(
            read_transcript(&dir.join("binary.md")),
            Err(DocumentError::NotAllowed(_))
        ));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn watch_reports_writes_replacements_and_removal() {
        use std::sync::mpsc;
        let dir = temp_dir("watch");
        let path = dir.join("P07.md");
        std::fs::write(&path, "eins\n").unwrap();
        let (tx, rx) = mpsc::channel();
        let _watch = start_watch(&path, move |c| {
            let _ = tx.send(c);
        })
        .unwrap();
        std::thread::sleep(Duration::from_millis(300));
        let next = || rx.recv_timeout(Duration::from_secs(5)).expect("no event");

        std::fs::write(dir.join("other.md"), "x").unwrap();
        std::fs::write(&path, "zwei\n").unwrap();
        assert_eq!(next(), Change::Changed);

        // Like an editor: write a temporary file, then rename it over.
        std::thread::sleep(Duration::from_millis(400));
        std::fs::write(dir.join(".P07.md.tmp"), "drei\n").unwrap();
        std::fs::rename(dir.join(".P07.md.tmp"), &path).unwrap();
        assert_eq!(next(), Change::Changed);

        std::thread::sleep(Duration::from_millis(400));
        while rx.try_recv().is_ok() {}
        std::fs::remove_file(&path).unwrap();
        assert_eq!(next(), Change::Removed);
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
