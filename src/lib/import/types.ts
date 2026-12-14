// Mirrors the Rust types in src-tauri/src/audio.rs (serde camelCase).

export type Location = { kind: "file"; value: string };

export interface Source {
  location: Location;
  track: number;
  speaker: string | null;
}

export interface AudioTrack {
  index: number;
  codec: string | null;
  channels: number | null;
  sampleRate: number | null;
  language: string | null;
  title: string | null;
}

export interface ProbeResult {
  durationSeconds: number | null;
  hasVideo: boolean;
  audioTracks: AudioTrack[];
  creationTime: string | null;
  /** Last change of the file in ms since 1970. */
  modifiedMs: number | null;
}

export interface PreparedAudio {
  wavPath: string;
  durationSeconds: number | null;
}

export type ImportErrorCode =
  | "notFound"
  | "unsupportedType"
  | "unreadable"
  | "noAudio"
  | "noSuchTrack"
  | "conversionFailed"
  | "cancelled"
  | "internal"
  | "multipleFiles";

export interface ImportError {
  code: ImportErrorCode;
  detail?: unknown;
}

export interface ProgressEvent {
  ratio: number | null;
  seconds: number;
}
