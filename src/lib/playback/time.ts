// Time helpers for playback (#25), pure for tests.

import { parseTimestamp } from "../format";

const STAMP = /\[(\d{2}:\d{2}:\d{2})\]/g;

/** The last timestamp in the text, in seconds; null if there is none. */
export function lastTimestamp(text: string): number | null {
  let last: string | null = null;
  for (const m of text.matchAll(STAMP)) last = m[1];
  return last === null ? null : parseTimestamp(last);
}

/** The timestamp for the caret in the source: the last one up to the end of its line. */
export function timestampAtCaret(text: string, caret: number): number | null {
  const lineEnd = text.indexOf("\n", caret);
  return lastTimestamp(text.slice(0, lineEnd === -1 ? text.length : lineEnd));
}

/** Extensions WebKit plays itself; other recordings are played through a WAV. */
export const NATIVE_EXTENSIONS = ["mp4", "m4a", "m4v", "mov", "mp3", "wav", "aac", "flac"];
