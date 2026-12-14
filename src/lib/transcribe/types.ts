// Mirrors the Rust types in src-tauri/src/transcribe.rs (serde camelCase).

export interface Options {
  /** Whisper model id, e.g. "large-v3-turbo". */
  model: string;
  /** ISO 639-1 code; null detects the language. */
  language: string | null;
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
}

export interface Transcript {
  model: string;
  language: string | null;
  durationSeconds: number;
  segments: Segment[];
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
