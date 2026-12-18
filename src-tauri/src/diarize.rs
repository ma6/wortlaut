// Speaker separation with sherpa-onnx (pyannote segmentation + CAM++
// embeddings) and the assignment of transcribed words to speakers.
//
// Whisper segments often run across a change of speaker ("in your country?
// In schools in my country?" is question and answer in one segment), so
// speakers are assigned per word, and turns are built from the words.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sherpa_onnx::{OfflineSpeakerDiarization, OfflineSpeakerDiarizationConfig};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::models::{self, ModelStatus};
use crate::transcribe::{self, Transcript, Word};

pub const PROGRESS_EVENT: &str = "diarize://progress";
const SEGMENTATION_MODEL: &str = "pyannote-segmentation-3.0";
const EMBEDDING_MODEL: &str = "campplus-voxceleb";
/// Clustering threshold when the number of people is unknown. The sherpa-onnx
/// default 0.5 found 3 and 5 people in two-person test interviews; 0.7 found
/// 2 in both, 0.9 merged both people of the German one. Profiles (#13) may
/// make it adjustable.
pub const UNKNOWN_SPEAKERS_THRESHOLD: f32 = 0.7;
/// Shift of the 10-second segmentation window as a share of it. 0.25 instead
/// of the default 0.1 halves the time with practically the same segments.
const WINDOW_SHIFT_RATIO: f32 = 0.25;
/// A word without overlap goes to the nearest speaker segment within this.
const NEAREST_SEGMENT_SECONDS: f64 = 1.0;
/// A single word shorter than this between two words of another speaker
/// takes their speaker.
const FLICKER_SECONDS: f64 = 0.5;
/// A change of speaker this many words after a sentence end moves back to it.
const SNAP_WORDS: usize = 3;
/// A run of one speaker shorter than this, inside a sentence, joins a
/// neighbour (#35): the separation often flips for a few words mid-sentence.
const SHORT_RUN_SECONDS: f64 = 1.0;
/// Within a sentence, a speaker with at least this share of the words takes
/// the rest (#35) …
const SENTENCE_MAJORITY: f64 = 0.6;
/// … as long as each run of the others is shorter than this; longer runs are
/// real speech even without a full stop before them.
const MINORITY_RUN_SECONDS: f64 = 2.5;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeakerSegment {
    pub start: f64,
    pub end: f64,
    pub speaker: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Diarization {
    pub speakers: u32,
    pub segments: Vec<SpeakerSegment>,
}

/// What one person says until someone else speaks.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    /// 0-based, in order of first appearance; None without speaker separation.
    pub speaker: Option<u32>,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub words: Vec<Word>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeakerTime {
    pub speaker: u32,
    pub seconds: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Merged {
    pub turns: Vec<Turn>,
    /// Speaking time per person, from the speaker separation.
    pub speakers: Vec<SpeakerTime>,
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum DiarizeError {
    #[error("speaker separation models are not installed")]
    ModelsMissing,
    #[error("audio cannot be read: {0}")]
    UnreadableAudio(String),
    #[error("cancelled")]
    Cancelled,
    #[error("speaker separation failed: {0}")]
    Failed(String),
}

impl From<models::ModelError> for DiarizeError {
    fn from(e: models::ModelError) -> Self {
        Self::Failed(e.to_string())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub ratio: f64,
}

/// sherpa-onnx cannot stop a running separation. Cancelling only drops the
/// result; the next run waits until the previous one has finished.
#[derive(Default)]
pub struct DiarizeState {
    busy: Arc<Mutex<()>>,
    cancel: Mutex<Option<Arc<AtomicBool>>>,
}

fn model_paths<R: Runtime>(app: &AppHandle<R>) -> Result<(PathBuf, PathBuf), DiarizeError> {
    let path = |id: &str| -> Result<PathBuf, DiarizeError> {
        let spec = models::spec(id).ok_or(DiarizeError::ModelsMissing)?;
        let path = models::model_path(app, spec)?;
        if models::status_on_disk(&path, spec) != ModelStatus::Installed {
            return Err(DiarizeError::ModelsMissing);
        }
        Ok(path)
    };
    Ok((path(SEGMENTATION_MODEL)?, path(EMBEDDING_MODEL)?))
}

pub async fn diarize<R: Runtime>(
    app: &AppHandle<R>,
    wav_path: PathBuf,
    speakers: Option<u32>,
) -> Result<Diarization, DiarizeError> {
    let (segmentation, embedding) = model_paths(app)?;
    let state = app.state::<DiarizeState>();
    let cancel = Arc::new(AtomicBool::new(false));
    *state.cancel.lock().expect("lock") = Some(cancel.clone());
    let busy = state.busy.clone();

    let emitter = app.clone();
    let flag = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _running = busy.lock().unwrap_or_else(|e| e.into_inner());
        if flag.load(Ordering::Relaxed) {
            return Err(DiarizeError::Cancelled);
        }
        let samples = transcribe::read_wav(&wav_path)
            .map_err(|e| DiarizeError::UnreadableAudio(e.to_string()))?;
        run(&segmentation, &embedding, &samples, speakers, |ratio| {
            let _ = emitter.emit(PROGRESS_EVENT, ProgressEvent { ratio });
        })
    })
    .await
    .unwrap_or_else(|e| Err(DiarizeError::Failed(e.to_string())));

    let mut current = state.cancel.lock().expect("lock");
    if current.as_ref().is_some_and(|c| Arc::ptr_eq(c, &cancel)) {
        *current = None;
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(DiarizeError::Cancelled);
    }
    result
}

pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    if let Some(flag) = app
        .state::<DiarizeState>()
        .cancel
        .lock()
        .expect("lock")
        .as_ref()
    {
        flag.store(true, Ordering::Relaxed);
    }
}

/// Waits up to `timeout` for a running separation to end; false if it still
/// runs. sherpa-onnx cannot be stopped, and ending the process under it makes
/// ONNX throw in that thread (#92), so the exit asks here first.
pub fn wait_idle<R: Runtime>(app: &AppHandle<R>, timeout: std::time::Duration) -> bool {
    cancel(app);
    let busy = app.state::<DiarizeState>().busy.clone();
    let start = std::time::Instant::now();
    loop {
        if busy.try_lock().is_ok() {
            return true;
        }
        if start.elapsed() >= timeout {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

/// Runs the separation on 16 kHz mono samples. `on_progress` gets 0.0 to 1.0.
pub fn run(
    segmentation: &Path,
    embedding: &Path,
    samples: &[f32],
    speakers: Option<u32>,
    mut on_progress: impl FnMut(f64),
) -> Result<Diarization, DiarizeError> {
    let threads = transcribe::thread_count();
    let mut config = OfflineSpeakerDiarizationConfig::default();
    config.segmentation.pyannote.model = Some(segmentation.to_string_lossy().into_owned());
    config.segmentation.pyannote.window_shift_ratio = WINDOW_SHIFT_RATIO;
    config.segmentation.num_threads = threads;
    config.embedding.model = Some(embedding.to_string_lossy().into_owned());
    config.embedding.num_threads = threads;
    match speakers {
        Some(n) => config.clustering.num_clusters = n as i32,
        None => {
            config.clustering.num_clusters = -1;
            config.clustering.threshold = UNKNOWN_SPEAKERS_THRESHOLD;
        }
    }

    let sd = OfflineSpeakerDiarization::create(&config)
        .ok_or_else(|| DiarizeError::Failed("cannot load the speaker separation models".into()))?;
    let result = sd
        .process_with_callback(samples, |done, total| {
            if total > 0 {
                on_progress(f64::from(done) / f64::from(total));
            }
        })
        .ok_or_else(|| DiarizeError::Failed("speaker separation returned nothing".into()))?;

    let segments: Vec<SpeakerSegment> = result
        .sort_by_start_time()
        .into_iter()
        .map(|s| SpeakerSegment {
            start: f64::from(s.start),
            end: f64::from(s.end),
            speaker: s.speaker.max(0) as u32,
        })
        .collect();
    Ok(Diarization {
        speakers: result.num_speakers().max(0) as u32,
        segments,
    })
}

// --- Assigning words to speakers ---------------------------------------------

/// Builds turns from the transcript and, if available, the speaker
/// separation. Speakers are renumbered by first appearance.
pub fn merge(transcript: &Transcript, diarization: Option<&Diarization>) -> Merged {
    merge_with(transcript, diarization, true)
}

/// `refine` runs the sentence-level steps of #35; off only to compare.
fn merge_with(transcript: &Transcript, diarization: Option<&Diarization>, refine: bool) -> Merged {
    let Some(diarization) = diarization.filter(|d| !d.segments.is_empty()) else {
        let turns = transcript
            .segments
            .iter()
            .map(|s| Turn {
                speaker: None,
                start: s.start,
                end: s.end,
                text: s.text.clone(),
                words: s.words.clone(),
            })
            .collect();
        return Merged {
            turns,
            speakers: vec![],
        };
    };

    let words = all_words(transcript);
    let mut assigned: Vec<Option<u32>> = words
        .iter()
        .map(|w| speaker_for(w, &diarization.segments))
        .collect();
    // Words without a nearby speaker segment take the previous speaker; at the
    // start, the next known one.
    for i in 1..assigned.len() {
        if assigned[i].is_none() {
            assigned[i] = assigned[i - 1];
        }
    }
    for i in (0..assigned.len().saturating_sub(1)).rev() {
        if assigned[i].is_none() {
            assigned[i] = assigned[i + 1];
        }
    }
    smooth(&words, &mut assigned);
    snap_to_sentences(&words, &mut assigned);
    if refine {
        absorb_short_runs(&words, &mut assigned);
        majority_per_sentence(&words, &mut assigned);
    }

    // Renumber: whoever speaks first is person 0; speakers without words follow.
    let mut order: Vec<u32> = Vec::new();
    let first_seen = assigned
        .iter()
        .flatten()
        .copied()
        .chain(diarization.segments.iter().map(|s| s.speaker));
    for raw in first_seen {
        if !order.contains(&raw) {
            order.push(raw);
        }
    }
    let renumber = |raw: u32| order.iter().position(|&o| o == raw).unwrap_or(0) as u32;

    let mut turns: Vec<Turn> = Vec::new();
    for (word, speaker) in words.into_iter().zip(assigned) {
        let speaker = speaker.map(renumber);
        match turns.last_mut() {
            Some(turn) if turn.speaker == speaker => {
                turn.end = turn.end.max(word.end);
                turn.text.push(' ');
                turn.text.push_str(&word.text);
                turn.words.push(word);
            }
            _ => turns.push(Turn {
                speaker,
                start: word.start,
                end: word.end,
                text: word.text.clone(),
                words: vec![word],
            }),
        }
    }

    let mut speakers: Vec<SpeakerTime> = (0..order.len() as u32)
        .map(|speaker| SpeakerTime {
            speaker,
            seconds: 0.0,
        })
        .collect();
    for s in &diarization.segments {
        speakers[renumber(s.speaker) as usize].seconds += (s.end - s.start).max(0.0);
    }
    Merged { turns, speakers }
}

/// The words of all segments; a segment without word timing counts as one word.
fn all_words(transcript: &Transcript) -> Vec<Word> {
    transcript
        .segments
        .iter()
        .flat_map(|s| {
            if s.words.is_empty() {
                vec![Word {
                    start: s.start,
                    end: s.end,
                    text: s.text.clone(),
                    probability: 1.0,
                }]
            } else {
                s.words.clone()
            }
        })
        .collect()
}

/// The speaker overlapping the word most; without overlap the nearest
/// segment within NEAREST_SEGMENT_SECONDS.
fn speaker_for(word: &Word, segments: &[SpeakerSegment]) -> Option<u32> {
    let mut overlap: Vec<(u32, f64)> = Vec::new();
    for s in segments {
        let o = word.end.min(s.end) - word.start.max(s.start);
        if o > 0.0 {
            match overlap.iter_mut().find(|(sp, _)| *sp == s.speaker) {
                Some((_, total)) => *total += o,
                None => overlap.push((s.speaker, o)),
            }
        }
    }
    if let Some((speaker, _)) = overlap.iter().max_by(|a, b| a.1.total_cmp(&b.1)) {
        return Some(*speaker);
    }
    let middle = (word.start + word.end) / 2.0;
    segments
        .iter()
        .map(|s| {
            let distance = if middle < s.start {
                s.start - middle
            } else {
                middle - s.end
            };
            (s.speaker, distance.max(0.0))
        })
        .filter(|(_, d)| *d <= NEAREST_SEGMENT_SECONDS)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(speaker, _)| speaker)
}

/// Whisper word times often start right after the previous word and reach
/// back into the pause, so changes of speaker come a word or two late
/// ("… it is important. Do | you ever go …"). A change up to SNAP_WORDS
/// words after a sentence end moves back to that sentence end.
fn snap_to_sentences(words: &[Word], assigned: &mut [Option<u32>]) {
    for i in 1..assigned.len() {
        if assigned[i] == assigned[i - 1] || ends_sentence(&words[i - 1]) {
            continue;
        }
        let previous = assigned[i - 1];
        let start = (1..=SNAP_WORDS)
            .map_while(|k| {
                i.checked_sub(k)
                    .filter(|&j| j >= 1 && assigned[j] == previous)
            })
            .find(|&j| ends_sentence(&words[j - 1]));
        if let Some(j) = start {
            let next = assigned[i];
            assigned[j..i].fill(next);
        }
    }
}

fn ends_sentence(w: &Word) -> bool {
    w.text.trim_end_matches(['"', '\u{201d}', '\u{201c}', ')']).ends_with(['.', '?', '!', '…'])
}

/// Runs of the same speaker as index ranges.
fn runs(assigned: &[Option<u32>]) -> Vec<std::ops::Range<usize>> {
    let mut out: Vec<std::ops::Range<usize>> = Vec::new();
    for (i, speaker) in assigned.iter().enumerate() {
        match out.last_mut() {
            Some(run) if assigned[run.start] == *speaker => run.end = i + 1,
            _ => out.push(i..i + 1),
        }
    }
    out
}

fn seconds_of(words: &[Word], run: &std::ops::Range<usize>) -> f64 {
    words[run.end - 1].end - words[run.start].start
}

/// A short run that neither starts nor ends at a sentence boundary joins the
/// neighbour with the longer run: "… they shouldn't feel | bad about | it …".
fn absorb_short_runs(words: &[Word], assigned: &mut [Option<u32>]) {
    let all = runs(assigned);
    for (k, run) in all.iter().enumerate() {
        let starts_sentence = run.start == 0 || ends_sentence(&words[run.start - 1]);
        // The end of the recording counts as a boundary too.
        let ends = run.end == words.len() || ends_sentence(&words[run.end - 1]);
        if starts_sentence || ends || seconds_of(words, run) >= SHORT_RUN_SECONDS {
            continue;
        }
        let before = k.checked_sub(1).map(|j| &all[j]);
        let after = all.get(k + 1);
        let target = match (before, after) {
            (Some(b), Some(a)) => {
                if seconds_of(words, b) >= seconds_of(words, a) {
                    b
                } else {
                    a
                }
            }
            (Some(b), None) => b,
            (None, Some(a)) => a,
            (None, None) => continue,
        };
        let speaker = assigned[target.start];
        assigned[run.clone()].fill(speaker);
    }
}

/// Within one sentence the speaker of most words takes the short runs of the
/// others. A sentence said by one person alone ("Yes.") is never touched.
fn majority_per_sentence(words: &[Word], assigned: &mut [Option<u32>]) {
    let mut start = 0;
    for end in 1..=words.len() {
        // Only finished sentences: the last words may end without a full stop.
        if !ends_sentence(&words[end - 1]) {
            continue;
        }
        let sentence = start..end;
        start = end;
        let mut counts: Vec<(Option<u32>, usize)> = Vec::new();
        for speaker in &assigned[sentence.clone()] {
            match counts.iter_mut().find(|(s, _)| s == speaker) {
                Some((_, n)) => *n += 1,
                None => counts.push((*speaker, 1)),
            }
        }
        if counts.len() < 2 {
            continue;
        }
        let (best, n) = *counts.iter().max_by_key(|(_, n)| *n).unwrap();
        if (n as f64) < SENTENCE_MAJORITY * sentence.len() as f64 {
            continue;
        }
        let others_short = runs(&assigned[sentence.clone()])
            .iter()
            .map(|r| (r.start + sentence.start)..(r.end + sentence.start))
            .filter(|r| assigned[r.start] != best)
            .all(|r| seconds_of(words, &r) < MINORITY_RUN_SECONDS);
        if others_short {
            assigned[sentence].fill(best);
        }
    }
}

/// A single short word between two words of the same other speaker joins
/// them, unless it is a sentence of its own.
fn smooth(words: &[Word], assigned: &mut [Option<u32>]) {
    for i in 1..assigned.len().saturating_sub(1) {
        let (before, after) = (assigned[i - 1], assigned[i + 1]);
        // A whole sentence of one word ("Yes.") is a real answer (#35).
        let own_sentence = ends_sentence(&words[i - 1]) && ends_sentence(&words[i]);
        if before == after
            && assigned[i] != before
            && !own_sentence
            && words[i].end - words[i].start < FLICKER_SECONDS
        {
            assigned[i] = before;
        }
    }
}

// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcribe::Segment;

    fn word(text: &str, start: f64, end: f64) -> Word {
        Word {
            start,
            end,
            text: text.into(),
            probability: 0.9,
        }
    }

    fn transcript(words: Vec<Word>) -> Transcript {
        Transcript {
            model: "small".into(),
            language: Some("de".into()),
            duration_seconds: 60.0,
            segments: vec![Segment {
                language: None,
                start: words.first().map_or(0.0, |w| w.start),
                end: words.last().map_or(0.0, |w| w.end),
                text: words
                    .iter()
                    .map(|w| w.text.as_str())
                    .collect::<Vec<_>>()
                    .join(" "),
                no_speech_probability: 0.0,
                words,
            }],
        }
    }

    fn seg(start: f64, end: f64, speaker: u32) -> SpeakerSegment {
        SpeakerSegment {
            start,
            end,
            speaker,
        }
    }

    fn diarization(segments: Vec<SpeakerSegment>) -> Diarization {
        Diarization {
            speakers: 2,
            segments,
        }
    }

    #[test]
    fn splits_one_whisper_segment_at_the_change_of_speaker() {
        // Question and answer in one whisper segment.
        let t = transcript(vec![
            word("In", 0.0, 0.3),
            word("your", 0.3, 0.6),
            word("country?", 0.6, 1.2),
            word("In", 1.6, 1.8),
            word("schools", 1.8, 2.3),
            word("here.", 2.3, 2.9),
        ]);
        // The raw ids are arbitrary: speaker 7 talks first.
        let d = diarization(vec![seg(0.0, 1.3, 7), seg(1.5, 3.0, 2)]);
        let m = merge(&t, Some(&d));
        assert_eq!(m.turns.len(), 2);
        assert_eq!(m.turns[0].speaker, Some(0));
        assert_eq!(m.turns[0].text, "In your country?");
        assert_eq!(m.turns[1].speaker, Some(1));
        assert_eq!(m.turns[1].text, "In schools here.");
        assert_eq!((m.turns[1].start, m.turns[1].end), (1.6, 2.9));
    }

    #[test]
    fn largest_overlap_wins() {
        let t = transcript(vec![word("Ja", 1.0, 2.0)]);
        let d = diarization(vec![seg(0.0, 1.3, 0), seg(1.3, 3.0, 1)]);
        assert_eq!(merge(&t, Some(&d)).turns[0].speaker, Some(0)); // renumbered: 1 speaks first
        assert_eq!(speaker_for(&t.segments[0].words[0], &d.segments), Some(1));
    }

    #[test]
    fn words_without_overlap_use_the_nearest_segment_or_the_previous_speaker() {
        let segments = vec![seg(0.0, 1.0, 0), seg(5.0, 6.0, 1)];
        assert_eq!(speaker_for(&word("a", 1.2, 1.4), &segments), Some(0));
        assert_eq!(speaker_for(&word("b", 4.5, 4.8), &segments), Some(1));
        assert_eq!(speaker_for(&word("c", 2.5, 3.0), &segments), None);

        let t = transcript(vec![
            word("Hallo", 0.2, 0.8),
            word("äh", 2.5, 3.0),
            word("ja", 5.2, 5.6),
        ]);
        let m = merge(&t, Some(&diarization(segments)));
        assert_eq!(m.turns.len(), 2);
        assert_eq!(m.turns[0].text, "Hallo äh");
        assert_eq!(m.turns[1].text, "ja");
    }

    #[test]
    fn late_changes_move_back_to_the_sentence_end() {
        let t = transcript(vec![
            word("important.", 0.0, 1.0),
            word("Do", 1.0, 1.8), // starts in the pause, mostly overlaps speaker A
            word("you", 2.0, 2.2),
            word("go?", 2.2, 2.6),
            word("Yes.", 3.0, 3.4),
            word("Now", 3.4, 4.2),
            word("let's", 4.2, 4.5),
            word("talk.", 4.6, 5.0),
        ]);
        let d = diarization(vec![
            seg(0.0, 1.5, 0),
            seg(1.9, 2.7, 1),
            seg(2.9, 4.5, 0),
            seg(4.55, 5.1, 1),
        ]);
        let m = merge(&t, Some(&d));
        let texts: Vec<&str> = m.turns.iter().map(|t| t.text.as_str()).collect();
        assert_eq!(
            texts,
            vec!["important.", "Do you go?", "Yes.", "Now let's talk."]
        );
    }

    #[test]
    fn changes_far_from_a_sentence_end_stay() {
        let t = transcript(vec![
            word("one.", 0.0, 0.5),
            word("two", 0.5, 1.0),
            word("three", 1.0, 1.5),
            word("four", 1.5, 2.0),
            word("five", 2.0, 2.5),
            word("six", 2.6, 3.0),
        ]);
        let d = diarization(vec![seg(0.0, 2.5, 0), seg(2.55, 3.0, 1)]);
        let m = merge(&t, Some(&d));
        assert_eq!(m.turns[1].text, "six");
    }

    #[test]
    fn a_short_flip_inside_a_sentence_joins_its_neighbours() {
        // Speaker 1 is heard for "feel bad" in the middle of speaker 0's sentence.
        let t = transcript(vec![
            word("They", 0.0, 0.3),
            word("shouldn't", 0.3, 0.8),
            word("feel", 0.8, 1.1),
            word("bad", 1.1, 1.4),
            word("about", 1.4, 1.7),
            word("it.", 1.7, 2.0),
        ]);
        let d = diarization(vec![seg(0.0, 0.8, 0), seg(0.8, 1.4, 1), seg(1.4, 2.0, 0)]);
        let m = merge(&t, Some(&d));
        assert_eq!(m.turns.len(), 1);
        assert_eq!(merge_with(&t, Some(&d), false).turns.len(), 3);
    }

    #[test]
    fn the_majority_of_a_sentence_takes_its_end() {
        // "… or anything like that." flips to speaker 1 at the end of the sentence.
        let t = transcript(vec![
            word("Has", 0.0, 0.3),
            word("an", 0.3, 0.4),
            word("accent,", 0.4, 0.9),
            word("they", 1.0, 1.2),
            word("shouldn't", 1.2, 1.6),
            word("feel", 1.6, 1.9),
            word("bad", 1.9, 2.2),
            word("or", 2.3, 2.4),
            word("anything", 2.4, 2.8),
            word("like", 2.8, 3.0),
            word("that.", 3.0, 3.3),
            word("Okay.", 4.0, 4.5),
        ]);
        let d = diarization(vec![seg(0.0, 2.25, 0), seg(2.25, 3.4, 1), seg(3.9, 4.6, 1)]);
        let texts: Vec<String> = merge(&t, Some(&d)).turns.iter().map(|t| t.text.clone()).collect();
        assert_eq!(
            texts,
            vec!["Has an accent, they shouldn't feel bad or anything like that.", "Okay."]
        );
    }

    #[test]
    fn short_answers_and_long_runs_stay() {
        let t = transcript(vec![
            word("Do", 0.0, 0.2),
            word("you", 0.2, 0.4),
            word("agree?", 0.4, 0.8),
            word("Yes.", 1.0, 1.3),
            word("And", 1.5, 1.7),
            word("then", 1.7, 1.9),
            word("we", 1.9, 2.0),
            word("went", 2.0, 2.2),
            word("home", 2.2, 2.4),
            word("and", 2.4, 2.6),
            word("my", 2.6, 2.8),
            word("colleague", 3.0, 4.0),
            word("explained", 4.0, 5.0),
            word("everything.", 5.0, 6.0),
        ]);
        // Speaker 1 answers "Yes."; later speaker 1 talks for three seconds.
        let d = diarization(vec![seg(0.0, 0.9, 0), seg(0.9, 1.4, 1), seg(1.4, 2.9, 0), seg(2.9, 6.0, 1)]);
        let texts: Vec<String> = merge(&t, Some(&d)).turns.iter().map(|t| t.text.clone()).collect();
        assert_eq!(texts[1], "Yes.");
        assert_eq!(texts.len(), 4, "{texts:?}");
    }

    #[test]
    fn a_single_short_word_does_not_flicker() {
        let t = transcript(vec![
            word("Das", 0.0, 0.4),
            word("ist", 0.4, 0.6),
            word("gut", 0.6, 1.0),
        ]);
        let d = diarization(vec![seg(0.0, 0.4, 0), seg(0.4, 0.6, 1), seg(0.6, 1.0, 0)]);
        let m = merge(&t, Some(&d));
        assert_eq!(m.turns.len(), 1);
        assert_eq!(m.turns[0].text, "Das ist gut");
    }

    #[test]
    fn counts_speaking_time_per_person() {
        let t = transcript(vec![word("a", 0.0, 1.0), word("b", 2.0, 3.0)]);
        let d = diarization(vec![seg(0.0, 1.5, 4), seg(2.0, 3.0, 9), seg(4.0, 6.0, 4)]);
        let m = merge(&t, Some(&d));
        assert_eq!(
            m.speakers,
            vec![
                SpeakerTime {
                    speaker: 0,
                    seconds: 3.5
                },
                SpeakerTime {
                    speaker: 1,
                    seconds: 1.0
                }
            ]
        );
    }

    #[test]
    fn without_speaker_separation_each_segment_is_a_turn() {
        let t = transcript(vec![word("Hallo", 0.0, 0.5)]);
        let m = merge(&t, None);
        assert_eq!(m.turns.len(), 1);
        assert_eq!(m.turns[0].speaker, None);
        assert!(m.speakers.is_empty());
        assert_eq!(merge(&t, Some(&diarization(vec![]))).turns[0].speaker, None);
    }

    #[test]
    fn errors_serialize_as_codes() {
        let json = serde_json::to_string(&DiarizeError::ModelsMissing).unwrap();
        assert_eq!(json, r#"{"code":"modelsMissing"}"#);
    }

    /// Counts changes of speaker in the middle of a sentence (#35), with and
    /// without the sentence-level steps. Needs the whisper and speaker models
    /// and a 16 kHz mono WAV:
    /// `TT_WAV=… cargo test --release -- --ignored mid_sentence --nocapture`
    #[test]
    #[ignore]
    fn mid_sentence_changes_in_a_real_interview() {
        let home = std::env::var("HOME").unwrap();
        let dir = PathBuf::from(home).join("Library/Application Support/com.martin-gude.wortlaut/models");
        let file = |id: &str| dir.join(models::spec(id).unwrap().file_name);
        let wav = PathBuf::from(std::env::var("TT_WAV").expect("TT_WAV"));
        let samples = transcribe::read_wav(&wav).unwrap();
        let ctx = transcribe::load_context(&file("large-v3-turbo")).unwrap();
        let options = transcribe::Options {
            model: "large-v3-turbo".into(),
            language: Some("en".into()),
            prompt: None,
        };
        let t = transcribe::run(&ctx, &samples, &options, Default::default(), |_| {}).unwrap();
        let d = run(
            &file(SEGMENTATION_MODEL),
            &file(EMBEDDING_MODEL),
            &samples,
            Some(2),
            |_| {},
        )
        .unwrap();
        let mid = |m: &Merged| {
            m.turns
                .windows(2)
                .filter(|w| !w[0].words.last().is_some_and(ends_sentence))
                .count()
        };
        let before = merge_with(&t, Some(&d), false);
        let after = merge(&t, Some(&d));
        println!(
            "turns {} -> {}, mid-sentence changes {} -> {}",
            before.turns.len(),
            after.turns.len(),
            mid(&before),
            mid(&after)
        );
        for w in after.turns.windows(2).filter(|w| !w[0].words.last().is_some_and(ends_sentence)) {
            println!("  …{} | {}…", tail(&w[0].text), head(&w[1].text));
        }
        assert!(mid(&after) <= mid(&before));
    }

    fn tail(text: &str) -> String {
        let words: Vec<&str> = text.split_whitespace().collect();
        words[words.len().saturating_sub(6)..].join(" ")
    }

    fn head(text: &str) -> String {
        text.split_whitespace().take(6).collect::<Vec<_>>().join(" ")
    }

    /// Needs the models and testdata:
    /// `cargo test --release -- --ignored separates_speakers --nocapture`
    #[test]
    #[ignore]
    fn separates_speakers_in_testdata() {
        let home = std::env::var("HOME").unwrap();
        let dir = PathBuf::from(home).join("Library/Application Support/com.martin-gude.wortlaut/models");
        let file = |id: &str| dir.join(models::spec(id).unwrap().file_name);
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata");
        for name in ["en-interview-excerpt.wav", "de-interview-excerpt.wav"] {
            let samples = transcribe::read_wav(&root.join(name)).unwrap();
            for speakers in [Some(2), None] {
                let started = std::time::Instant::now();
                let mut last = 0.0;
                let d = run(
                    &file(SEGMENTATION_MODEL),
                    &file(EMBEDDING_MODEL),
                    &samples,
                    speakers,
                    |r| last = r,
                )
                .unwrap();
                let changes = d
                    .segments
                    .windows(2)
                    .filter(|w| w[0].speaker != w[1].speaker)
                    .count();
                println!(
                    "{name} {speakers:?}: {} people, {} segments, {changes} changes, {:.1} s",
                    d.speakers,
                    d.segments.len(),
                    started.elapsed().as_secs_f64()
                );
                assert_eq!(d.speakers, 2, "both interviews have two people");
                assert!(changes >= 3);
                assert!((last - 1.0).abs() < 1e-9);
            }
        }
    }
}
