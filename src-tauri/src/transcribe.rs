// Speech recognition with whisper.cpp (whisper-rs, Metal on macOS).
//
// Input is the 16 kHz mono WAV from `audio::prepare`. The result is kept in
// memory with segment and word timing plus a probability per word; later
// steps (speaker separation, export, uncertain passages) build on it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

use crate::models::{self, ModelKind, ModelStatus};

pub const PROGRESS_EVENT: &str = "transcribe://progress";
const SAMPLE_RATE: u32 = 16_000;

/// Options for one transcription. Later tickets add fields here (language
/// list #6, glossary #10, reading aids #11); profiles (#13) store this struct.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    /// Whisper model id from the catalog, e.g. "large-v3-turbo".
    pub model: String,
    /// ISO 639-1 code like "de"; None detects the language.
    #[serde(default)]
    pub language: Option<String>,
    /// Text whisper takes as what was said before (#10): filler words for
    /// the verbatim mode and the glossary. Built in src/lib/transcribe/prompt.ts.
    #[serde(default)]
    pub prompt: Option<String>,
}

/// The prompt as whisper takes it: without NUL bytes, None if empty.
pub fn clean_prompt(prompt: Option<&str>) -> Option<String> {
    let text: String = prompt?.chars().filter(|c| *c != '\0').collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub start: f64,
    pub end: f64,
    pub text: String,
    /// Lowest token probability within the word, 0.0 to 1.0.
    pub probability: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub no_speech_probability: f32,
    pub words: Vec<Word>,
    /// Set when the recording was transcribed in regions of one language
    /// each (#27); None for a single run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    pub model: String,
    /// The language used, detected or chosen.
    pub language: Option<String>,
    pub duration_seconds: f64,
    pub segments: Vec<Segment>,
}

/// Errors as codes; the frontend turns them into sentences (docs/sprache.md).
#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum TranscribeError {
    #[error("model not installed: {0}")]
    ModelMissing(String),
    #[error("audio cannot be read: {0}")]
    UnreadableAudio(String),
    #[error("a transcription is already running")]
    AlreadyRunning,
    #[error("cancelled")]
    Cancelled,
    #[error("transcription failed: {0}")]
    Failed(String),
}

impl From<models::ModelError> for TranscribeError {
    fn from(e: models::ModelError) -> Self {
        Self::Failed(e.to_string())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub ratio: f64,
}

/// One transcription at a time; the loaded model stays in memory until a
/// different one is needed, because loading turbo takes a few seconds.
#[derive(Default)]
pub struct TranscribeState {
    running: Mutex<Option<Arc<AtomicBool>>>,
    context: Mutex<Option<(String, Arc<WhisperContext>)>>,
}

fn installed_model_path<R: Runtime>(
    app: &AppHandle<R>,
    model: &str,
) -> Result<PathBuf, TranscribeError> {
    let spec = models::spec(model)
        .filter(|s| s.kind == ModelKind::Whisper)
        .ok_or_else(|| TranscribeError::ModelMissing(model.to_string()))?;
    let path = models::model_path(app, spec)?;
    if models::status_on_disk(&path, spec) != ModelStatus::Installed {
        return Err(TranscribeError::ModelMissing(model.to_string()));
    }
    Ok(path)
}

pub async fn transcribe<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    options: Options,
) -> Result<Transcript, TranscribeError> {
    let model_path = installed_model_path(app, &options.model)?;

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<TranscribeState>();
        let mut running = state.running.lock().expect("lock");
        if running.is_some() {
            return Err(TranscribeError::AlreadyRunning);
        }
        *running = Some(cancel.clone());
    }

    let worker_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let ctx = cached_context(&worker_app, &options.model, &model_path)?;
        let samples = read_wav(&wav_path)?;
        let emitter = worker_app.clone();
        run(&ctx, &samples, &options, cancel, move |ratio| {
            let _ = emitter.emit(PROGRESS_EVENT, ProgressEvent { ratio });
        })
    })
    .await
    .unwrap_or_else(|e| Err(TranscribeError::Failed(e.to_string())));

    app.state::<TranscribeState>()
        .running
        .lock()
        .expect("lock")
        .take();
    result
}

// --- Regions of one language each (#27) ------------------------------------

/// A stretch of the recording with its language and prompt.
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Region {
    pub start: f64,
    pub end: f64,
    pub language: String,
    #[serde(default)]
    pub prompt: Option<String>,
}

/// Sample range of a stretch in seconds, clamped to the recording.
pub fn sample_range(start: f64, end: f64, len: usize) -> std::ops::Range<usize> {
    let at = |t: f64| ((t.max(0.0) * f64::from(SAMPLE_RATE)) as usize).min(len);
    let (a, b) = (at(start), at(end));
    a..b.max(a)
}

/// Moves the times of a region's transcript to the whole recording.
pub fn shift(segments: &mut [Segment], offset: f64, language: &str) {
    for segment in segments {
        segment.start += offset;
        segment.end += offset;
        segment.language = Some(language.to_string());
        for word in &mut segment.words {
            word.start += offset;
            word.end += offset;
        }
    }
}

/// The language spoken longest over the regions.
pub fn main_language(regions: &[Region]) -> Option<String> {
    let mut time: Vec<(String, f64)> = Vec::new();
    for r in regions {
        match time.iter_mut().find(|(l, _)| *l == r.language) {
            Some((_, t)) => *t += r.end - r.start,
            None => time.push((r.language.clone(), r.end - r.start)),
        }
    }
    time.into_iter()
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(l, _)| l)
}

/// Transcribes each region in its language. Emits `transcribe://progress`
/// over the whole length; cancelled like `transcribe`.
pub async fn transcribe_regions<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    regions: Vec<Region>,
    model: String,
) -> Result<Transcript, TranscribeError> {
    let model_path = installed_model_path(app, &model)?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<TranscribeState>();
        let mut running = state.running.lock().expect("lock");
        if running.is_some() {
            return Err(TranscribeError::AlreadyRunning);
        }
        *running = Some(cancel.clone());
    }

    let worker_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let ctx = cached_context(&worker_app, &model, &model_path)?;
        let samples = read_wav(&wav_path)?;
        let total: f64 = regions
            .iter()
            .map(|r| (r.end - r.start).max(0.0))
            .sum::<f64>()
            .max(0.001);
        let mut done = 0.0;
        let mut segments = Vec::new();
        for region in &regions {
            let range = sample_range(region.start, region.end, samples.len());
            let length = (region.end - region.start).max(0.0);
            // Under a tenth of a second there is nothing to recognise.
            if range.len() < (SAMPLE_RATE / 10) as usize {
                done += length;
                continue;
            }
            let options = Options {
                model: model.clone(),
                language: Some(region.language.clone()),
                prompt: region.prompt.clone(),
            };
            let emitter = worker_app.clone();
            let before = done;
            let part = run(
                &ctx,
                &samples[range],
                &options,
                cancel.clone(),
                move |ratio| {
                    let _ = emitter.emit(
                        PROGRESS_EVENT,
                        ProgressEvent {
                            ratio: ((before + ratio * length) / total).min(1.0),
                        },
                    );
                },
            )?;
            let mut part_segments = part.segments;
            shift(&mut part_segments, region.start, &region.language);
            segments.extend(part_segments);
            done += length;
        }
        Ok(Transcript {
            model: model.clone(),
            language: main_language(&regions),
            duration_seconds: samples.len() as f64 / f64::from(SAMPLE_RATE),
            segments,
        })
    })
    .await
    .unwrap_or_else(|e| Err(TranscribeError::Failed(e.to_string())));

    app.state::<TranscribeState>()
        .running
        .lock()
        .expect("lock")
        .take();
    result
}

/// Detects the language of some stretches together, e.g. everything one
/// person says (#27).
pub async fn detect_language_in<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    ranges: Vec<(f64, f64)>,
    model: String,
    allowed: Vec<String>,
) -> Result<Detection, TranscribeError> {
    let model_path = installed_model_path(app, &model)?;
    let worker_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ctx = cached_context(&worker_app, &model, &model_path)?;
        let samples = read_wav(&wav_path)?;
        let joined: Vec<f32> = ranges
            .iter()
            .flat_map(|(a, b)| samples[sample_range(*a, *b, samples.len())].iter().copied())
            .collect();
        if joined.is_empty() {
            return Ok(combine(&[], &allowed));
        }
        detect(&ctx, &joined, &allowed)
    })
    .await
    .unwrap_or_else(|e| Err(TranscribeError::Failed(e.to_string())))
}

pub const DETECT_PROGRESS_EVENT: &str = "transcribe://detect-progress";

/// Detects the language of each stretch on its own (#60): where in the
/// interview the language changes. A stretch is one or more time ranges,
/// joined; keep it within 30 s, whisper's window. Model and WAV are loaded
/// once. Emits `transcribe://detect-progress`, mapped onto `progress`
/// (from, to), so several calls make one bar; cancelled like `transcribe`.
pub async fn detect_languages_in<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    stretches: Vec<Vec<(f64, f64)>>,
    model: String,
    allowed: Vec<String>,
    progress: (f64, f64),
) -> Result<Vec<Detection>, TranscribeError> {
    let model_path = installed_model_path(app, &model)?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<TranscribeState>();
        let mut running = state.running.lock().expect("lock");
        if running.is_some() {
            return Err(TranscribeError::AlreadyRunning);
        }
        *running = Some(cancel.clone());
    }

    let worker_app = app.clone();
    let worker_cancel = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let ctx = cached_context(&worker_app, &model, &model_path)?;
        let samples = read_wav(&wav_path)?;
        let mut state = ctx
            .create_state()
            .map_err(|e| TranscribeError::Failed(e.to_string()))?;
        let mut detections = Vec::with_capacity(stretches.len());
        for (i, ranges) in stretches.iter().enumerate() {
            if worker_cancel.load(Ordering::Relaxed) {
                return Err(TranscribeError::Cancelled);
            }
            let joined: Vec<f32> = ranges
                .iter()
                .flat_map(|(a, b)| samples[sample_range(*a, *b, samples.len())].iter().copied())
                .collect();
            detections.push(if joined.is_empty() {
                combine(&[], &allowed)
            } else {
                detect_with(&mut state, &joined, &allowed)?
            });
            let done = (i + 1) as f64 / stretches.len().max(1) as f64;
            let _ = worker_app.emit(
                DETECT_PROGRESS_EVENT,
                ProgressEvent {
                    ratio: progress.0 + done * (progress.1 - progress.0),
                },
            );
        }
        Ok(detections)
    })
    .await
    .unwrap_or_else(|e| Err(TranscribeError::Failed(e.to_string())));

    app.state::<TranscribeState>()
        .running
        .lock()
        .expect("lock")
        .take();
    result
}

// --- Language detection ----------------------------------------------------

/// All language codes whisper knows, e.g. "en", "de", "yue".
pub fn whisper_languages() -> Vec<&'static str> {
    (0..=whisper_rs::get_lang_max_id())
        .filter_map(whisper_rs::get_lang_str)
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LanguageProbability {
    pub code: String,
    pub probability: f32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    /// Most likely language among the allowed ones.
    pub language: Option<String>,
    /// The allowed languages, most likely first.
    pub probabilities: Vec<LanguageProbability>,
    /// Most likely language of all, allowed or not.
    pub top_overall: Option<LanguageProbability>,
}

const WINDOW_SECONDS: usize = 30;
const MAX_WINDOWS: usize = 5;
/// Windows quieter than this (RMS, about -40 dBFS) are mostly silence.
const SILENCE_RMS: f32 = 0.01;

/// Detects the language from up to five 30-second windows spread over the
/// recording, instead of only the first 30 seconds as whisper does.
pub async fn detect_language<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    model: String,
    allowed: Vec<String>,
) -> Result<Detection, TranscribeError> {
    let model_path = installed_model_path(app, &model)?;
    let worker_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ctx = cached_context(&worker_app, &model, &model_path)?;
        let samples = read_wav(&wav_path)?;
        detect(&ctx, &samples, &allowed)
    })
    .await
    .unwrap_or_else(|e| Err(TranscribeError::Failed(e.to_string())))
}

pub fn detect(
    ctx: &WhisperContext,
    samples: &[f32],
    allowed: &[String],
) -> Result<Detection, TranscribeError> {
    let failed = |e: whisper_rs::WhisperError| TranscribeError::Failed(e.to_string());
    let mut state = ctx.create_state().map_err(failed)?;
    detect_with(&mut state, samples, allowed)
}

/// Like `detect`, with a state that is reused for many stretches.
fn detect_with(
    state: &mut whisper_rs::WhisperState,
    samples: &[f32],
    allowed: &[String],
) -> Result<Detection, TranscribeError> {
    let failed = |e: whisper_rs::WhisperError| TranscribeError::Failed(e.to_string());
    let threads = thread_count() as usize;

    let windows = sample_windows(samples.len(), SAMPLE_RATE as usize);
    let mut voiced: Vec<&[f32]> = windows
        .iter()
        .map(|r| &samples[r.clone()])
        .filter(|w| rms(w) >= SILENCE_RMS)
        .collect();
    if voiced.is_empty() {
        // All quiet: use the loudest window rather than nothing.
        if let Some(loudest) = windows
            .iter()
            .map(|r| &samples[r.clone()])
            .max_by(|a, b| rms(a).total_cmp(&rms(b)))
        {
            voiced.push(loudest);
        }
    }

    let mut per_window = Vec::new();
    for window in voiced {
        state.pcm_to_mel(window, threads).map_err(failed)?;
        let (_, probs) = state.lang_detect(0, threads).map_err(failed)?;
        per_window.push(probs);
    }
    Ok(combine(&per_window, allowed))
}

/// Sample ranges of up to five windows, centred at 10, 30, 50, 70 and 90 %.
/// Short recordings get fewer windows, at least one.
pub fn sample_windows(len: usize, rate: usize) -> Vec<std::ops::Range<usize>> {
    let window = WINDOW_SECONDS * rate;
    if len <= window {
        return if len == 0 { vec![] } else { vec![0..len] };
    }
    let n = (len / window).clamp(1, MAX_WINDOWS);
    (0..n)
        .map(|i| {
            let centre = len * (2 * i + 1) / (2 * n);
            let start = centre.saturating_sub(window / 2).min(len - window);
            start..start + window
        })
        .collect()
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

/// Averages the per-window probabilities (indexed by whisper language id) and
/// picks the most likely allowed language.
pub fn combine(per_window: &[Vec<f32>], allowed: &[String]) -> Detection {
    let ids = per_window.iter().map(Vec::len).max().unwrap_or(0);
    let mut mean = vec![0.0f32; ids];
    for probs in per_window {
        for (m, p) in mean.iter_mut().zip(probs) {
            *m += p / per_window.len() as f32;
        }
    }
    let named: Vec<LanguageProbability> = mean
        .iter()
        .enumerate()
        .filter_map(|(id, &p)| {
            whisper_rs::get_lang_str(id as i32).map(|code| LanguageProbability {
                code: code.to_string(),
                probability: p,
            })
        })
        .collect();
    let by_probability =
        |a: &LanguageProbability, b: &LanguageProbability| b.probability.total_cmp(&a.probability);

    let top_overall = named.iter().min_by(|a, b| by_probability(a, b)).cloned();
    let mut probabilities: Vec<LanguageProbability> = named
        .into_iter()
        .filter(|l| allowed.contains(&l.code))
        .collect();
    probabilities.sort_by(by_probability);
    Detection {
        language: probabilities.first().map(|l| l.code.clone()),
        probabilities,
        top_overall,
    }
}

pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    if let Some(flag) = app
        .state::<TranscribeState>()
        .running
        .lock()
        .expect("lock")
        .as_ref()
    {
        flag.store(true, Ordering::Relaxed);
    }
}

/// Frees the Whisper model before the process ends (#92). ggml tears its
/// Metal device down in a static destructor after `exit` and aborts
/// (`GGML_ASSERT([rsets->data count] == 0)`) if a context still holds
/// buffers. A running transcription is cancelled first and gets a moment
/// to let go of its copy.
pub fn release<R: Runtime>(app: &AppHandle<R>) {
    cancel(app);
    let cached = app.state::<TranscribeState>().context.lock().expect("lock").take();
    if let Some((_, ctx)) = cached
        && !wait_until_sole(&ctx, Duration::from_secs(5))
    {
        eprintln!("whisper context still in use at exit");
    }
}

/// Waits until `arc` is the only copy left; false when the time runs out.
fn wait_until_sole<T>(arc: &Arc<T>, timeout: Duration) -> bool {
    let start = Instant::now();
    while Arc::strong_count(arc) > 1 {
        if start.elapsed() >= timeout {
            return false;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    true
}

fn cached_context<R: Runtime>(
    app: &AppHandle<R>,
    model: &str,
    path: &Path,
) -> Result<Arc<WhisperContext>, TranscribeError> {
    let state = app.state::<TranscribeState>();
    let mut cached = state.context.lock().expect("lock");
    if let Some((id, ctx)) = cached.as_ref()
        && id == model
    {
        return Ok(ctx.clone());
    }
    // Free the previous model before loading the next one.
    *cached = None;
    let ctx = Arc::new(load_context(path)?);
    *cached = Some((model.to_string(), ctx.clone()));
    Ok(ctx)
}

pub fn load_context(path: &Path) -> Result<WhisperContext, TranscribeError> {
    let path_str = path
        .to_str()
        .ok_or_else(|| TranscribeError::Failed("model path is not UTF-8".into()))?;
    WhisperContext::new_with_params(path_str, WhisperContextParameters::default())
        .map_err(|e| TranscribeError::Failed(e.to_string()))
}

/// Reads the WAV written by `audio::prepare` (16 kHz, mono, 16 bit).
pub fn read_wav(path: &Path) -> Result<Vec<f32>, TranscribeError> {
    let unreadable = |e: &dyn std::fmt::Display| TranscribeError::UnreadableAudio(e.to_string());
    let mut reader = hound::WavReader::open(path).map_err(|e| unreadable(&e))?;
    let spec = reader.spec();
    if spec.sample_rate != SAMPLE_RATE
        || spec.channels != 1
        || spec.bits_per_sample != 16
        || spec.sample_format != hound::SampleFormat::Int
    {
        return Err(TranscribeError::UnreadableAudio(format!(
            "unexpected format {spec:?}"
        )));
    }
    reader
        .samples::<i16>()
        .map(|s| {
            s.map(|v| f32::from(v) / 32768.0)
                .map_err(|e| unreadable(&e))
        })
        .collect()
}

/// Runs whisper on the samples. `on_progress` gets 0.0 to 1.0.
pub fn run(
    ctx: &WhisperContext,
    samples: &[f32],
    options: &Options,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(f64) + 'static,
) -> Result<Transcript, TranscribeError> {
    let failed = |e: whisper_rs::WhisperError| TranscribeError::Failed(e.to_string());
    let mut state = ctx.create_state().map_err(failed)?;

    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_n_threads(thread_count());
    params.set_language(Some(options.language.as_deref().unwrap_or("auto")));
    params.set_token_timestamps(true);
    if let Some(prompt) = clean_prompt(options.prompt.as_deref()) {
        params.set_initial_prompt(&prompt);
    }
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    let mut last_percent = -1;
    params.set_progress_callback_safe(move |percent: i32| {
        if percent != last_percent {
            last_percent = percent;
            on_progress(f64::from(percent.clamp(0, 100)) / 100.0);
        }
    });
    // `set_abort_callback_safe` in whisper-rs 0.16 casts its closure to the
    // wrong type and aborts at random, so point the callback at the flag.
    // SAFETY: `cancel` outlives `state.full`, which is the only caller.
    unsafe {
        params.set_abort_callback(Some(abort_requested));
        params.set_abort_callback_user_data(Arc::as_ptr(&cancel) as *mut std::ffi::c_void);
    }

    let outcome = state.full(params, samples);
    if cancel.load(Ordering::Relaxed) {
        return Err(TranscribeError::Cancelled);
    }
    outcome.map_err(failed)?;

    let eot = ctx.token_eot();
    let mut segments = Vec::new();
    for segment in state.as_iter() {
        let tokens: Vec<RawToken> = (0..segment.n_tokens())
            .filter_map(|i| segment.get_token(i))
            .filter(|t| t.token_id() < eot)
            .map(|t| {
                let data = t.token_data();
                RawToken {
                    bytes: t.to_bytes().map(<[u8]>::to_vec).unwrap_or_default(),
                    t0: data.t0,
                    t1: data.t1,
                    p: data.p,
                }
            })
            .collect();
        let text = segment
            .to_str_lossy()
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if text.is_empty() {
            continue;
        }
        segments.push(Segment {
            start: centis(segment.start_timestamp()),
            end: centis(segment.end_timestamp()),
            text,
            no_speech_probability: segment.no_speech_probability(),
            words: group_words(&tokens),
            language: None,
        });
    }

    let language = whisper_rs::get_lang_str(state.full_lang_id_from_state()).map(str::to_string);
    Ok(Transcript {
        model: options.model.clone(),
        language,
        duration_seconds: samples.len() as f64 / f64::from(SAMPLE_RATE),
        segments,
    })
}

unsafe extern "C" fn abort_requested(flag: *mut std::ffi::c_void) -> bool {
    // SAFETY: set in `run` to a live `AtomicBool`.
    unsafe { (*(flag as *const AtomicBool)).load(Ordering::Relaxed) }
}

pub fn thread_count() -> i32 {
    std::thread::available_parallelism()
        .map(|n| n.get().min(8) as i32)
        .unwrap_or(4)
}

/// whisper.cpp counts time in hundredths of a second.
fn centis(t: i64) -> f64 {
    t as f64 / 100.0
}

/// A text token as whisper returns it. Its bytes may end in the middle of a
/// UTF-8 character (umlauts are often split), so words are decoded only once
/// all their bytes are together.
#[derive(Debug, Clone)]
pub struct RawToken {
    pub bytes: Vec<u8>,
    pub t0: i64,
    pub t1: i64,
    pub p: f32,
}

/// Joins tokens to words: a token starting with a space begins a new word,
/// everything else (word pieces, punctuation) belongs to the current one.
pub fn group_words(tokens: &[RawToken]) -> Vec<Word> {
    struct Pending {
        bytes: Vec<u8>,
        t0: i64,
        t1: i64,
        p: f32,
    }
    fn finish(pending: Pending, words: &mut Vec<Word>) {
        let text = String::from_utf8_lossy(&pending.bytes).trim().to_string();
        if !text.is_empty() {
            words.push(Word {
                start: centis(pending.t0),
                end: centis(pending.t1.max(pending.t0)),
                text,
                probability: pending.p,
            });
        }
    }

    let mut words = Vec::new();
    let mut current: Option<Pending> = None;
    for token in tokens {
        if token.bytes.is_empty() {
            continue;
        }
        let starts_word = token.bytes[0] == b' ';
        match current.as_mut() {
            Some(pending) if !starts_word => {
                pending.bytes.extend_from_slice(&token.bytes);
                pending.t1 = token.t1;
                pending.p = pending.p.min(token.p);
            }
            _ => {
                if let Some(done) = current.take() {
                    finish(done, &mut words);
                }
                current = Some(Pending {
                    bytes: token.bytes.clone(),
                    t0: token.t0,
                    t1: token.t1,
                    p: token.p,
                });
            }
        }
    }
    if let Some(done) = current {
        finish(done, &mut words);
    }
    words
}

// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    #[test]
    fn waits_until_the_other_copy_is_gone() {
        let ctx = std::sync::Arc::new(());
        let copy = ctx.clone();
        let worker = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(60));
            drop(copy);
        });
        assert!(super::wait_until_sole(&ctx, std::time::Duration::from_secs(2)));
        worker.join().unwrap();
    }

    #[test]
    fn gives_up_when_the_copy_stays() {
        let ctx = std::sync::Arc::new(());
        let _copy = ctx.clone();
        assert!(!super::wait_until_sole(&ctx, std::time::Duration::from_millis(50)));
    }

    use super::*;

    fn tok(text: &[u8], t0: i64, t1: i64, p: f32) -> RawToken {
        RawToken {
            bytes: text.to_vec(),
            t0,
            t1,
            p,
        }
    }

    #[test]
    fn groups_pieces_and_punctuation_into_words() {
        let words = group_words(&[
            tok(b" Hallo", 0, 40, 0.9),
            tok(b",", 40, 42, 0.8),
            tok(b" Inter", 50, 80, 0.95),
            tok(b"view", 80, 110, 0.6),
            tok(b".", 110, 112, 0.99),
        ]);
        assert_eq!(
            words,
            vec![
                Word {
                    start: 0.0,
                    end: 0.42,
                    text: "Hallo,".into(),
                    probability: 0.8
                },
                Word {
                    start: 0.5,
                    end: 1.12,
                    text: "Interview.".into(),
                    probability: 0.6
                },
            ]
        );
    }

    #[test]
    fn joins_umlauts_split_across_tokens() {
        // "für" with "ü" (C3 BC) split between two tokens.
        let words = group_words(&[tok(b" f\xC3", 0, 10, 0.9), tok(b"\xBCr", 10, 20, 0.7)]);
        assert_eq!(words.len(), 1);
        assert_eq!(words[0].text, "für");
        assert_eq!(words[0].probability, 0.7);
    }

    #[test]
    fn first_token_without_space_starts_a_word_and_empty_tokens_are_skipped() {
        let words = group_words(&[
            tok(b"Ja", 0, 10, 0.9),
            tok(b"", 10, 10, 0.1),
            tok(b" ", 10, 11, 0.5),
        ]);
        assert_eq!(words.len(), 1);
        assert_eq!(words[0].text, "Ja");
        assert_eq!(words[0].probability, 0.9);
    }

    #[test]
    fn knows_whisper_languages() {
        let langs = whisper_languages();
        assert!(langs.len() >= 99, "{}", langs.len());
        assert!(langs.contains(&"de") && langs.contains(&"en"));
        assert_eq!(langs[0], "en");
    }

    #[test]
    fn spreads_windows_over_the_recording() {
        let rate = 10; // 10 samples per second keeps the numbers readable
        assert!(sample_windows(0, rate).is_empty());
        assert_eq!(sample_windows(200, rate), vec![0..200]); // 20 s
        assert_eq!(sample_windows(300, rate), vec![0..300]); // exactly 30 s
        // 70 s: two windows, centred at 17.5 s and 52.5 s.
        assert_eq!(sample_windows(700, rate), vec![25..325, 375..675]);
        // 50 min: five windows centred at 10, 30, 50, 70, 90 %.
        let w = sample_windows(30_000, rate);
        assert_eq!(w.len(), 5);
        assert_eq!(w[0], 2_850..3_150);
        assert_eq!(w[4], 26_850..27_150);
        assert!(w.iter().all(|r| r.end <= 30_000 && r.len() == 300));
    }

    fn probs(pairs: &[(&str, f32)]) -> Vec<f32> {
        let mut v = vec![0.0; whisper_rs::get_lang_max_id() as usize + 1];
        for (code, p) in pairs {
            let id = (0..v.len() as i32)
                .find(|&i| whisper_rs::get_lang_str(i) == Some(code))
                .unwrap();
            v[id as usize] = *p;
        }
        v
    }

    #[test]
    fn majority_over_windows_wins() {
        // First window sounds English (small talk), the rest German.
        let windows = vec![
            probs(&[("en", 0.9), ("de", 0.1)]),
            probs(&[("de", 0.95), ("en", 0.05)]),
            probs(&[("de", 0.9), ("en", 0.1)]),
        ];
        let d = combine(&windows, &["de".into(), "en".into()]);
        assert_eq!(d.language.as_deref(), Some("de"));
        assert_eq!(d.probabilities.len(), 2);
        assert_eq!(d.probabilities[0].code, "de");
        assert_eq!(d.top_overall.unwrap().code, "de");
    }

    #[test]
    fn only_allowed_languages_are_chosen() {
        let windows = vec![probs(&[("es", 0.7), ("en", 0.2), ("de", 0.1)])];
        let d = combine(&windows, &["de".into(), "en".into()]);
        assert_eq!(d.language.as_deref(), Some("en"));
        let top = d.top_overall.unwrap();
        assert_eq!(top.code, "es");
        assert!((top.probability - 0.7).abs() < 1e-6);
    }

    #[test]
    fn nothing_to_combine() {
        let d = combine(&[], &["de".into()]);
        assert_eq!(d.language, None);
        assert_eq!(d.top_overall, None);
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&TranscribeError::ModelMissing("small".into())).unwrap();
        assert_eq!(json, r#"{"code":"modelMissing","detail":"small"}"#);
        let json = serde_json::to_string(&TranscribeError::Cancelled).unwrap();
        assert_eq!(json, r#"{"code":"cancelled"}"#);
    }

    #[test]
    fn options_default_to_detecting_the_language() {
        let options: Options = serde_json::from_str(r#"{"model":"small"}"#).unwrap();
        assert_eq!(options.language, None);
    }

    #[test]
    fn rejects_wav_in_the_wrong_format() {
        let path = std::env::temp_dir().join(format!("tt-wav-{}.wav", std::process::id()));
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 44_100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(&path, spec).unwrap();
        writer.write_sample(0i16).unwrap();
        writer.write_sample(0i16).unwrap();
        writer.finalize().unwrap();
        assert!(matches!(
            read_wav(&path),
            Err(TranscribeError::UnreadableAudio(_))
        ));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn regions_map_to_samples_and_times() {
        assert_eq!(sample_range(1.0, 2.5, 100_000), 16_000..40_000);
        assert_eq!(sample_range(-1.0, 10.0, 32_000), 0..32_000);
        assert_eq!(sample_range(3.0, 2.0, 100_000), 48_000..48_000);

        let mut segments = vec![Segment {
            start: 0.5,
            end: 1.5,
            text: "Hallo".into(),
            no_speech_probability: 0.0,
            words: vec![Word {
                start: 0.5,
                end: 1.0,
                text: "Hallo".into(),
                probability: 0.9,
            }],
            language: None,
        }];
        shift(&mut segments, 10.0, "de");
        assert_eq!((segments[0].start, segments[0].end), (10.5, 11.5));
        assert_eq!(segments[0].words[0].start, 10.5);
        assert_eq!(segments[0].language.as_deref(), Some("de"));

        let region = |start: f64, end: f64, language: &str| Region {
            start,
            end,
            language: language.into(),
            prompt: None,
        };
        let regions = [
            region(0.0, 5.0, "de"),
            region(5.0, 9.0, "en"),
            region(9.0, 12.0, "en"),
        ];
        assert_eq!(main_language(&regions).as_deref(), Some("en"));
        assert_eq!(main_language(&[]), None);
    }

    /// testdata/mixed-interview.wav (scripts/fetch-testdata.sh): 20 s blocks,
    /// German first, then English, six in all. Each block is detected in its
    /// language. `cargo test --lib mixed -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn detects_the_language_of_each_block_in_a_mixed_recording() {
        let home = std::env::var("HOME").unwrap();
        let models =
            PathBuf::from(home).join("Library/Application Support/com.martin-gude.wortlaut/models");
        let spec = models::spec("large-v3-turbo").unwrap();
        let ctx = load_context(&models.join(spec.file_name)).unwrap();
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata");
        let samples = read_wav(&root.join("mixed-interview.wav")).unwrap();
        let allowed = vec!["de".to_string(), "en".to_string()];
        let mut found = Vec::new();
        for block in 0..6 {
            let range = sample_range(
                block as f64 * 20.0,
                (block + 1) as f64 * 20.0,
                samples.len(),
            );
            let detection = detect(&ctx, &samples[range], &allowed).unwrap();
            let expected = if block % 2 == 0 { "de" } else { "en" };
            println!(
                "block {block}: {:?} {:?}",
                detection.language,
                detection
                    .probabilities
                    .iter()
                    .map(|l| (l.code.as_str(), l.probability))
                    .collect::<Vec<_>>()
            );
            let confidence = detection.probabilities.first().map_or(0.0, |l| l.probability);
            found.push((detection.language, expected, confidence));
        }
        // Block 2 is German with many English words ("Heavy Metal Band") and
        // comes out unsure. The import only switches a region's language at
        // 0.8 or more, so only confident results have to be right.
        let confident: Vec<_> = found.iter().filter(|(_, _, c)| *c >= 0.8).collect();
        assert!(confident.len() >= 4, "too few confident blocks: {found:?}");
        for (language, expected, _) in confident {
            assert_eq!(language.as_deref(), Some(*expected));
        }
    }

    /// Short stretches (#60): 5 s and 10 s pieces of the German and English
    /// excerpts, detected with one reused state. Whatever reaches the
    /// switching thresholds (0.9 under 8 s, 0.8 above) must be right.
    /// `cargo test --release --lib short_stretches -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn detects_short_stretches() {
        let home = std::env::var("HOME").unwrap();
        let models =
            PathBuf::from(home).join("Library/Application Support/com.martin-gude.wortlaut/models");
        let spec = models::spec("large-v3-turbo").unwrap();
        let ctx = load_context(&models.join(spec.file_name)).unwrap();
        let mut state = ctx.create_state().unwrap();
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata");
        let allowed = vec!["de".to_string(), "en".to_string()];
        let started = std::time::Instant::now();
        let mut count = 0;
        for (file, expected) in [
            ("de-interview-excerpt.wav", "de"),
            ("en-interview-excerpt.wav", "en"),
        ] {
            let samples = read_wav(&root.join(file)).unwrap();
            let seconds = samples.len() as f64 / f64::from(SAMPLE_RATE);
            for (length, needed) in [(5.0, 0.9), (10.0, 0.8)] {
                let (mut sure, mut total) = (0, 0);
                let mut at = 0.0;
                while at + length <= seconds {
                    let range = sample_range(at, at + length, samples.len());
                    let detection = detect_with(&mut state, &samples[range], &allowed).unwrap();
                    let best = detection.probabilities.first().unwrap();
                    if best.probability >= needed {
                        assert_eq!(best.code, expected, "{file} at {at} s, {length} s: {best:?}");
                        sure += 1;
                    }
                    total += 1;
                    at += length;
                }
                count += total;
                println!("{file}, {length} s: {sure} of {total} sure");
            }
        }
        println!(
            "{count} stretches in {:.1} s",
            started.elapsed().as_secs_f64()
        );
    }

    /// Needs a downloaded model and testdata (`scripts/fetch-testdata.sh`):
    /// `cargo test --release -- --ignored transcribes_testdata --nocapture`
    #[test]
    #[ignore]
    fn transcribes_testdata() {
        let home = std::env::var("HOME").unwrap();
        let models =
            PathBuf::from(home).join("Library/Application Support/com.martin-gude.wortlaut/models");
        let model = std::env::var("TT_MODEL").unwrap_or_else(|_| "large-v3-turbo".into());
        let spec = models::spec(&model).unwrap();
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata");

        let ctx = load_context(&models.join(spec.file_name)).unwrap();
        for (file, lang) in [
            ("de-interview-excerpt.wav", "de"),
            ("en-interview-excerpt.wav", "en"),
        ] {
            let samples = read_wav(&root.join(file)).unwrap();
            let started = std::time::Instant::now();
            let options = Options {
                model: model.clone(),
                language: None,
                prompt: None,
            };
            let t = run(
                &ctx,
                &samples,
                &options,
                Arc::new(AtomicBool::new(false)),
                |_| {},
            )
            .unwrap();
            println!(
                "{file}: {:.1} s for {:.0} s audio",
                started.elapsed().as_secs_f64(),
                t.duration_seconds
            );
            for s in t.segments.iter().take(5) {
                println!("  [{:>6.2}] {}", s.start, s.text);
            }
            assert_eq!(t.language.as_deref(), Some(lang));
            assert!(!t.segments.is_empty());
            let words: Vec<&Word> = t.segments.iter().flat_map(|s| &s.words).collect();
            assert!(words.len() > 100);
            assert!(words.windows(2).all(|w| w[0].start <= w[1].start + 0.5));
            assert!(words.iter().all(|w| (0.0..=1.0).contains(&w.probability)));
        }

        // Detection: German behind 40 s of English small talk is still German.
        let de = read_wav(&root.join("de-interview-excerpt.wav")).unwrap();
        let en = read_wav(&root.join("en-interview-excerpt.wav")).unwrap();
        let allowed = vec!["de".to_string(), "en".to_string()];
        let started = std::time::Instant::now();
        assert_eq!(
            detect(&ctx, &de, &allowed).unwrap().language.as_deref(),
            Some("de")
        );
        println!("detect: {:.1} s", started.elapsed().as_secs_f64());
        assert_eq!(
            detect(&ctx, &en, &allowed).unwrap().language.as_deref(),
            Some("en")
        );
        let mut mixed = en[..40 * SAMPLE_RATE as usize].to_vec();
        mixed.extend_from_slice(&de);
        let first_only = combine(
            &[{
                let mut state = ctx.create_state().unwrap();
                state
                    .pcm_to_mel(&mixed[..30 * SAMPLE_RATE as usize], 4)
                    .unwrap();
                state.lang_detect(0, 4).unwrap().1
            }],
            &allowed,
        );
        assert_eq!(
            first_only.language.as_deref(),
            Some("en"),
            "whisper alone would say English"
        );
        assert_eq!(
            detect(&ctx, &mixed, &allowed).unwrap().language.as_deref(),
            Some("de")
        );

        // Cancelling stops the run and reports `cancelled`.
        let samples = read_wav(&root.join("de-interview-excerpt.wav")).unwrap();
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(2));
            flag.store(true, Ordering::Relaxed);
        });
        let options = Options {
            model,
            language: Some("de".into()),
            prompt: None,
        };
        assert_eq!(
            run(&ctx, &samples, &options, cancel, |_| {}),
            Err(TranscribeError::Cancelled)
        );
    }

    #[test]
    fn cleans_the_prompt() {
        assert_eq!(clean_prompt(None), None);
        assert_eq!(clean_prompt(Some("  ")), None);
        assert_eq!(
            clean_prompt(Some(" Ähm, Checkout\0 ")).as_deref(),
            Some("Ähm, Checkout")
        );
    }
}
