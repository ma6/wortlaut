// Mirrors the Rust types in src-tauri/src/transcribe.rs (serde camelCase).

export interface Options {
  /** Whisper model id, e.g. "large-v3-turbo". */
  model: string;
  /** ISO 639-1 code; null detects the language. */
  language: string | null;
  /** Filler words and glossary for whisper (#10), see prompt.ts. */
  prompt: string | null;
}

export interface Word {
  start: number;
  end: number;
  text: string;
  probability: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  noSpeechProbability: number;
  words: Word[];
  /** Set when regions were transcribed in different languages (#27). */
  language?: string | null;
}

export interface Transcript {
  model: string;
  language: string | null;
  durationSeconds: number;
  segments: Segment[];
  /** Sentences whisper made up in silence that were dropped (#73); app side only. */
  removed?: number;
}

export type TranscribeErrorCode = "modelMissing" | "unreadableAudio" | "alreadyRunning" | "cancelled" | "failed";

export interface TranscribeError {
  code: TranscribeErrorCode;
  detail?: unknown;
}

export interface TranscribeProgress {
  ratio: number;
}

export interface LanguageProbability {
  code: string;
  probability: number;
}

export interface Detection {
  /** Most likely language among the input languages. */
  language: string | null;
  probabilities: LanguageProbability[];
  /** Most likely language of all, maybe not an input language. */
  topOverall: LanguageProbability | null;
}

// Mirrors src-tauri/src/diarize.rs.

export interface SpeakerSegment {
  start: number;
  end: number;
  speaker: number;
}

export interface Diarization {
  speakers: number;
  segments: SpeakerSegment[];
}

export interface Turn {
  /** 0-based in order of first appearance; null without speaker separation. */
  speaker: number | null;
  start: number;
  end: number;
  text: string;
  words: Word[];
}

export interface SpeakerTime {
  speaker: number;
  seconds: number;
}

export interface Merged {
  turns: Turn[];
  speakers: SpeakerTime[];
}

export type DiarizeErrorCode = "modelsMissing" | "unreadableAudio" | "cancelled" | "failed";
