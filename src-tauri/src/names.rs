//! Finds people, organisations and places in a transcript (#12) with
//! GLiNER multi v2.1, a small local model, on the CPU. ONNX Runtime is
//! loaded at run time from a dylib that ships with the app
//! (scripts/fetch-onnxruntime.sh): sherpa-onnx links its own copy
//! statically, and a second linked copy would clash.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use gliner::model::GLiNER;
use gliner::model::input::text::TextInput;
use gliner::model::params::Parameters;
use gliner::model::pipeline::span::SpanMode;
use orp::params::RuntimeParameters;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::models::{self, ModelStatus};

pub const MODEL: &str = "gliner-multi-v2.1";
pub const TOKENIZER: &str = "gliner-multi-v2.1-tokenizer";
pub const LABELS: [&str; 3] = ["person", "organization", "location"];
/// Below this the model is mostly guessing (see the note in models.rs).
pub const THRESHOLD: f32 = 0.5;
/// Texts per inference call; progress is reported after each.
const BATCH: usize = 8;
pub const PROGRESS_EVENT: &str = "names://progress";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entity {
    /// Index of the text the entity was found in.
    pub index: usize,
    pub text: String,
    /// One of LABELS.
    pub label: String,
    pub probability: f32,
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum NamesError {
    #[error("name recognition model missing")]
    ModelsMissing,
    #[error("ONNX Runtime missing or unusable: {0}")]
    Runtime(String),
    #[error("{0}")]
    Failed(String),
}

impl From<models::ModelError> for NamesError {
    fn from(e: models::ModelError) -> Self {
        NamesError::Failed(e.to_string())
    }
}

/// The loaded model, kept until the app quits (about 1 GB in memory).
#[derive(Default)]
pub struct NamesState(Mutex<Option<GLiNER<SpanMode>>>);

#[derive(Clone, Serialize)]
pub struct ProgressEvent {
    pub ratio: f64,
}

/// libonnxruntime.dylib: in the app bundle under Frameworks, during
/// development in src-tauri/vendor.
pub fn runtime_path() -> Option<PathBuf> {
    let name = "libonnxruntime.dylib";
    let bundled = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("../Frameworks").join(name)));
    let dev = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("vendor/onnxruntime")
        .join(name);
    bundled.into_iter().chain([dev]).find(|p| p.is_file())
}

pub fn init_runtime() -> Result<(), NamesError> {
    static INIT: OnceLock<Result<(), String>> = OnceLock::new();
    INIT.get_or_init(|| {
        let path = runtime_path().ok_or_else(|| "libonnxruntime.dylib not found".to_string())?;
        check_loadable(&path)?;
        ort::init_from(path.to_string_lossy())
            .commit()
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
    .clone()
    .map_err(NamesError::Runtime)
}

/// Loads the dylib once before ort does: ort panics when it cannot load it,
/// and with `panic = "abort"` that ends the app (#84).
fn check_loadable(path: &Path) -> Result<(), String> {
    // SAFETY: the same library ort loads right after; its initialisers have
    // no side effects beyond setting up ONNX Runtime.
    unsafe { libloading::Library::new(path) }
        .map(drop)
        .map_err(|e| e.to_string())
}

pub fn load(tokenizer: &Path, model: &Path) -> Result<GLiNER<SpanMode>, NamesError> {
    init_runtime()?;
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(8));
    GLiNER::<SpanMode>::new(
        Parameters::default().with_threshold(THRESHOLD),
        RuntimeParameters::default().with_threads(threads),
        tokenizer,
        model,
    )
    .map_err(|e| NamesError::Failed(e.to_string()))
}

/// Runs the model over the texts in batches; `on_progress` gets 0.0 to 1.0.
pub fn find(
    model: &GLiNER<SpanMode>,
    texts: &[String],
    mut on_progress: impl FnMut(f64),
) -> Result<Vec<Entity>, NamesError> {
    let mut entities = Vec::new();
    for (batch, chunk) in texts.chunks(BATCH).enumerate() {
        let refs: Vec<&str> = chunk.iter().map(String::as_str).collect();
        let input =
            TextInput::from_str(&refs, &LABELS).map_err(|e| NamesError::Failed(e.to_string()))?;
        let output = model
            .inference(input)
            .map_err(|e| NamesError::Failed(e.to_string()))?;
        for (i, spans) in output.spans.iter().enumerate() {
            entities.extend(spans.iter().map(|s| Entity {
                index: batch * BATCH + i,
                text: s.text().to_string(),
                label: s.class().to_string(),
                probability: s.probability(),
            }));
        }
        on_progress(((batch + 1) * BATCH).min(texts.len()) as f64 / texts.len().max(1) as f64);
    }
    Ok(entities)
}

fn model_files<R: Runtime>(app: &AppHandle<R>) -> Result<(PathBuf, PathBuf), NamesError> {
    let path = |id: &str| -> Result<PathBuf, NamesError> {
        let spec = models::spec(id).ok_or(NamesError::ModelsMissing)?;
        let path = models::model_path(app, spec)?;
        if models::status_on_disk(&path, spec) != ModelStatus::Installed {
            return Err(NamesError::ModelsMissing);
        }
        Ok(path)
    };
    Ok((path(TOKENIZER)?, path(MODEL)?))
}

pub async fn find_entities<R: Runtime>(
    app: &AppHandle<R>,
    texts: Vec<String>,
) -> Result<Vec<Entity>, NamesError> {
    let (tokenizer, model_path) = model_files(app)?;
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<NamesState>();
        let mut loaded = state.0.lock().expect("lock");
        if loaded.is_none() {
            *loaded = Some(load(&tokenizer, &model_path)?);
        }
        let model = loaded.as_ref().expect("loaded above");
        find(model, &texts, |ratio| {
            let _ = app.emit_to("main", PROGRESS_EVENT, ProgressEvent { ratio });
        })
    })
    .await
    .map_err(|e| NamesError::Failed(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_runtime_during_development() {
        assert!(runtime_path().is_some(), "run scripts/fetch-onnxruntime.sh");
    }

    #[test]
    fn reports_a_runtime_that_does_not_load() {
        let not_a_library = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert!(check_loadable(&not_a_library).is_err());
        assert!(check_loadable(&runtime_path().unwrap()).is_ok());
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&NamesError::ModelsMissing).unwrap();
        assert_eq!(json, r#"{"code":"modelsMissing"}"#);
    }

    /// Needs the model: TT_GLINER=<folder with model_fp16.onnx and tokenizer.json>.
    #[test]
    #[ignore]
    fn finds_names_with_the_model() {
        let dir = PathBuf::from(std::env::var("TT_GLINER").expect("TT_GLINER"));
        let model = load(&dir.join("tokenizer.json"), &dir.join("model_fp16.onnx")).unwrap();
        let texts = [
            "Ich heiße Łucja Wiśniewska und arbeite bei Zalando in Berlin.",
            "Mein Kollege Jonas hat mir das gezeigt, wir waren bei Siemens in München.",
            "Thanks, Søren. I used it at Spotify in Stockholm with my friend Maria.",
        ]
        .map(String::from);
        let mut last = 0.0;
        let found = find(&model, &texts, |r| last = r).unwrap();
        assert_eq!(last, 1.0);
        let has = |t: &str, l: &str| found.iter().any(|e| e.text == t && e.label == l);
        assert!(has("Łucja Wiśniewska", "person"));
        assert!(has("Zalando", "organization"));
        assert!(has("Berlin", "location"));
        assert!(has("Jonas", "person"));
        assert!(has("Siemens", "organization"));
        assert!(has("Søren", "person"));
        assert!(has("Spotify", "organization"));
        assert!(!found.iter().any(|e| e.text == "Thanks"));
        assert_eq!(
            found.iter().find(|e| e.text == "Maria").map(|e| e.index),
            Some(2)
        );
    }
}
