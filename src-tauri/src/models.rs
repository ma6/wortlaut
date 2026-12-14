//! Model management: the speech recognition and speaker separation models are
//! not bundled with the app (1.6 GB) but downloaded on demand into the app data
//! folder, verified against a pinned SHA-256 and resumable.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::io::AsyncWriteExt;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ModelKind {
    /// whisper.cpp model, one of them is used per transcription.
    Whisper,
    /// Part of speaker separation; all of these are needed together.
    Diarization,
    /// Name recognition for pseudonymisation (#12), optional; all of these
    /// are needed together.
    Names,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSpec {
    pub id: &'static str,
    pub kind: ModelKind,
    pub file_name: &'static str,
    #[serde(skip)]
    pub url: &'static str,
    #[serde(skip)]
    pub sha256: &'static str,
    pub size_bytes: u64,
    pub license: &'static str,
}

/// Pinned models. Changing one means changing URL, size and SHA-256 together.
pub const CATALOG: &[ModelSpec] = &[
    ModelSpec {
        id: "large-v3-turbo",
        kind: ModelKind::Whisper,
        file_name: "ggml-large-v3-turbo.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
        sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
        size_bytes: 1_624_555_275,
        license: "MIT",
    },
    ModelSpec {
        id: "small",
        kind: ModelKind::Whisper,
        file_name: "ggml-small.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
        size_bytes: 487_601_967,
        license: "MIT",
    },
    ModelSpec {
        id: "pyannote-segmentation-3.0",
        kind: ModelKind::Diarization,
        file_name: "pyannote-segmentation-3.0.onnx",
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/main/model.onnx",
        sha256: "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079",
        size_bytes: 5_992_913,
        license: "MIT",
    },
    ModelSpec {
        id: "campplus-voxceleb",
        kind: ModelKind::Diarization,
        file_name: "3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx",
        sha256: "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5",
        size_bytes: 29_596_979,
        license: "Apache-2.0",
    },
    // GLiNER multi v2.1 (Apache-2.0) as ONNX in half precision: the int8
    // version loses most of its confidence (0.06 to 0.38 instead of 0.95 for
    // clear names), fp16 keeps it at half the size of fp32.
    ModelSpec {
        id: "gliner-multi-v2.1",
        kind: ModelKind::Names,
        file_name: "gliner-multi-v2.1-fp16.onnx",
        url: "https://huggingface.co/onnx-community/gliner_multi-v2.1/resolve/main/onnx/model_fp16.onnx",
        sha256: "9cec3c771bfa7e886e029cd013326b13ad7d18f58fac33824f43c106fbdfe920",
        size_bytes: 579_717_643,
        license: "Apache-2.0",
    },
    ModelSpec {
        id: "gliner-multi-v2.1-tokenizer",
        kind: ModelKind::Names,
        file_name: "gliner-multi-v2.1-tokenizer.json",
        url: "https://huggingface.co/onnx-community/gliner_multi-v2.1/resolve/main/tokenizer.json",
        sha256: "914bd3c8fb7b525af9e23b60d0ec7b1248ddb2b99014efd9c02ebeb022f8cab7",
        size_bytes: 16_331_948,
        license: "Apache-2.0",
    },
];

pub fn spec(id: &str) -> Option<&'static ModelSpec> {
    CATALOG.iter().find(|m| m.id == id)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum ModelStatus {
    Missing,
    /// A partial download exists and will be resumed.
    Partial {
        received_bytes: u64,
    },
    Downloading {
        received_bytes: u64,
    },
    Installed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    #[serde(flatten)]
    pub spec: ModelSpec,
    pub status: ModelStatus,
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum ModelError {
    #[error("unknown model {0}")]
    Unknown(String),
    #[error("already downloading")]
    AlreadyDownloading,
    #[error("network error: {0}")]
    Network(String),
    #[error("not enough disk space: need {needed}, have {available}")]
    DiskFull { needed: u64, available: u64 },
    #[error("checksum mismatch")]
    ChecksumMismatch,
    #[error("download cancelled")]
    Cancelled,
    #[error("file error: {0}")]
    Io(String),
}

impl From<std::io::Error> for ModelError {
    fn from(e: std::io::Error) -> Self {
        ModelError::Io(e.to_string())
    }
}

impl From<tauri::Error> for ModelError {
    fn from(e: tauri::Error) -> Self {
        ModelError::Io(e.to_string())
    }
}

#[derive(Default)]
pub struct ModelState {
    /// Cancellation flags of running downloads, by model id.
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
    progress: Mutex<HashMap<String, u64>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub id: String,
    pub received_bytes: u64,
    pub total_bytes: u64,
}

pub const PROGRESS_EVENT: &str = "models://progress";

pub fn models_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, ModelError> {
    let dir = app.path().app_data_dir()?.join("models");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn model_path<R: Runtime>(app: &AppHandle<R>, spec: &ModelSpec) -> Result<PathBuf, ModelError> {
    Ok(models_dir(app)?.join(spec.file_name))
}

fn part_path(path: &Path) -> PathBuf {
    let mut p = path.as_os_str().to_owned();
    p.push(".part");
    PathBuf::from(p)
}

/// Status from the file system. A completed file is only ever created by
/// renaming a verified download, so its presence with the right size counts.
pub fn status_on_disk(path: &Path, spec: &ModelSpec) -> ModelStatus {
    if std::fs::metadata(path).is_ok_and(|m| m.len() == spec.size_bytes) {
        return ModelStatus::Installed;
    }
    match std::fs::metadata(part_path(path)) {
        Ok(m) if m.len() > 0 && m.len() < spec.size_bytes => ModelStatus::Partial {
            received_bytes: m.len(),
        },
        _ => ModelStatus::Missing,
    }
}

pub fn list<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<ModelInfo>, ModelError> {
    let state = app.state::<ModelState>();
    let running = state.running.lock().expect("lock");
    let progress = state.progress.lock().expect("lock");
    CATALOG
        .iter()
        .map(|spec| {
            let status = if running.contains_key(spec.id) {
                ModelStatus::Downloading {
                    received_bytes: progress.get(spec.id).copied().unwrap_or(0),
                }
            } else {
                status_on_disk(&model_path(app, spec)?, spec)
            };
            Ok(ModelInfo {
                spec: spec.clone(),
                status,
            })
        })
        .collect()
}

/// SHA-256 of an existing partial file, so a resumed download can be verified
/// as a whole without keeping the hasher across app restarts.
fn hash_existing(path: &Path, hasher: &mut Sha256) -> std::io::Result<u64> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)?;
    let mut buf = vec![0u8; 1 << 20];
    let mut total = 0;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            return Ok(total);
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
}

pub async fn download<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<(), ModelError> {
    let spec = spec(id).ok_or_else(|| ModelError::Unknown(id.into()))?;
    let path = model_path(app, spec)?;
    if status_on_disk(&path, spec) == ModelStatus::Installed {
        return Ok(());
    }

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<ModelState>();
        let mut running = state.running.lock().expect("lock");
        if running.contains_key(id) {
            return Err(ModelError::AlreadyDownloading);
        }
        running.insert(id.to_string(), cancel.clone());
    }

    let result = run_download(spec, &path, &cancel, |received| {
        app.state::<ModelState>()
            .progress
            .lock()
            .expect("lock")
            .insert(spec.id.into(), received);
        let _ = app.emit(
            PROGRESS_EVENT,
            ProgressEvent {
                id: spec.id.into(),
                received_bytes: received,
                total_bytes: spec.size_bytes,
            },
        );
    })
    .await;

    let state = app.state::<ModelState>();
    state.running.lock().expect("lock").remove(id);
    state.progress.lock().expect("lock").remove(id);
    // A final event so every window refreshes the status.
    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressEvent {
            id: id.into(),
            received_bytes: 0,
            total_bytes: spec.size_bytes,
        },
    );
    result
}

async fn run_download(
    spec: &ModelSpec,
    path: &Path,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u64),
) -> Result<(), ModelError> {
    let part = part_path(path);
    let mut hasher = Sha256::new();
    let mut received = if part.exists() {
        hash_existing(&part, &mut hasher)?
    } else {
        0
    };
    if received > spec.size_bytes {
        std::fs::remove_file(&part)?;
        hasher = Sha256::new();
        received = 0;
    }

    let dir = path.parent().expect("model path has a parent");
    let available = fs4::available_space(dir)?;
    let needed = spec.size_bytes - received;
    if available < needed {
        return Err(ModelError::DiskFull { needed, available });
    }

    let client = reqwest::Client::builder()
        .user_agent(concat!("Wortlaut/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| ModelError::Network(e.to_string()))?;
    let mut request = client.get(spec.url);
    if received > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={received}-"));
    }
    let response = request
        .send()
        .await
        .map_err(|e| ModelError::Network(e.to_string()))?;
    let status = response.status();
    if !status.is_success() {
        return Err(ModelError::Network(format!("HTTP {status}")));
    }

    let mut file = if received > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT {
        tokio::fs::OpenOptions::new()
            .append(true)
            .open(&part)
            .await?
    } else {
        // Server ignored the range: start over.
        hasher = Sha256::new();
        received = 0;
        tokio::fs::File::create(&part).await?
    };

    let mut stream = response.bytes_stream();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            file.flush().await?;
            // The partial file stays and is resumed next time.
            return Err(ModelError::Cancelled);
        }
        let chunk = chunk.map_err(|e| ModelError::Network(e.to_string()))?;
        hasher.update(&chunk);
        file.write_all(&chunk).await?;
        received += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = Instant::now();
            on_progress(received);
        }
    }
    file.flush().await?;
    file.sync_all().await?;
    drop(file);

    let digest = hex::encode(hasher.finalize());
    if received != spec.size_bytes || digest != spec.sha256 {
        let _ = std::fs::remove_file(&part);
        return Err(ModelError::ChecksumMismatch);
    }
    std::fs::rename(&part, path)?;
    Ok(())
}

pub fn cancel<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if let Some(flag) = app
        .state::<ModelState>()
        .running
        .lock()
        .expect("lock")
        .get(id)
    {
        flag.store(true, Ordering::Relaxed);
    }
}

pub fn delete<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<(), ModelError> {
    let spec = spec(id).ok_or_else(|| ModelError::Unknown(id.into()))?;
    cancel(app, id);
    let path = model_path(app, spec)?;
    for p in [path.clone(), part_path(&path)] {
        match std::fs::remove_file(&p) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_is_consistent() {
        let mut ids = std::collections::HashSet::new();
        for m in CATALOG {
            assert!(ids.insert(m.id), "duplicate id {}", m.id);
            assert!(m.url.starts_with("https://"), "{} must use https", m.id);
            assert_eq!(m.sha256.len(), 64, "{} sha256", m.id);
            assert!(
                m.sha256
                    .chars()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
            );
            assert!(m.size_bytes > 0);
            assert!(
                ["MIT", "Apache-2.0"].contains(&m.license),
                "{} license",
                m.id
            );
        }
        assert!(CATALOG.iter().any(|m| m.kind == ModelKind::Whisper));
        assert!(CATALOG.iter().any(|m| m.kind == ModelKind::Diarization));
        assert!(CATALOG.iter().any(|m| m.kind == ModelKind::Names));
    }

    #[test]
    fn status_reflects_files() {
        let dir = std::env::temp_dir().join(format!("tt-models-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let spec = ModelSpec {
            id: "test",
            kind: ModelKind::Whisper,
            file_name: "test.bin",
            url: "https://example.org",
            sha256: "",
            size_bytes: 10,
            license: "MIT",
        };
        let path = dir.join(spec.file_name);
        assert_eq!(status_on_disk(&path, &spec), ModelStatus::Missing);

        std::fs::write(part_path(&path), b"abcd").unwrap();
        assert_eq!(
            status_on_disk(&path, &spec),
            ModelStatus::Partial { received_bytes: 4 }
        );

        std::fs::write(&path, b"0123456789").unwrap();
        assert_eq!(status_on_disk(&path, &spec), ModelStatus::Installed);

        std::fs::write(&path, b"short").unwrap();
        assert_ne!(
            status_on_disk(&path, &spec),
            ModelStatus::Installed,
            "wrong size is not installed"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn hashes_partial_files() {
        let dir = std::env::temp_dir().join(format!("tt-hash-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("x.part");
        std::fs::write(&p, b"hello world").unwrap();
        let mut h = Sha256::new();
        assert_eq!(hash_existing(&p, &mut h).unwrap(), 11);
        assert_eq!(
            hex::encode(h.finalize()),
            "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Downloads the smallest real model (6 MB), cancels, resumes and
    /// verifies. Needs network: `cargo test -- --ignored`.
    #[tokio::test]
    #[ignore]
    async fn downloads_resumes_and_verifies_a_real_model() {
        let spec = spec("pyannote-segmentation-3.0").unwrap();
        let dir = std::env::temp_dir().join(format!("tt-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(spec.file_name);

        let cancel = AtomicBool::new(false);
        let result = run_download(spec, &path, &cancel, |received| {
            if received > 1_000_000 {
                cancel.store(true, Ordering::Relaxed);
            }
        })
        .await;
        assert_eq!(result, Err(ModelError::Cancelled));
        assert!(matches!(
            status_on_disk(&path, spec),
            ModelStatus::Partial { .. }
        ));

        let cancel = AtomicBool::new(false);
        run_download(spec, &path, &cancel, |_| {}).await.unwrap();
        assert_eq!(status_on_disk(&path, spec), ModelStatus::Installed);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&ModelError::DiskFull {
            needed: 2,
            available: 1,
        })
        .unwrap();
        assert_eq!(
            json,
            r#"{"code":"diskFull","detail":{"needed":2,"available":1}}"#
        );
    }
}
