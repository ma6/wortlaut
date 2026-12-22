// The context menu of the transcript text (#110): which commands, in which
// order. Separators are `null`; the menu drops those at the ends or doubled.

export type TranscriptCommand =
  | "cut"
  | "copy"
  | "paste"
  | "quote"
  | "quotePseudonymised"
  | "playHere"
  | "assign"
  | "mark"
  | "note"
  | "retranscribe"
  | "clip";

export interface TranscriptMenuState {
  /** Text is selected. */
  selection: boolean;
  /** The recording can be played. */
  playable: boolean;
  /** A pseudonymised version: no playback, no clips. */
  pseudonymized: boolean;
  /** Timed turns from our own transcription (#60). */
  retranscribable: boolean;
}

export function transcriptMenu(s: TranscriptMenuState): (TranscriptCommand | null)[] {
  const out: (TranscriptCommand | null)[] = [];
  if (s.selection) out.push("cut", "copy");
  out.push("paste", null);
  if (s.selection) out.push("quote", "quotePseudonymised", null);
  if (s.playable && !s.pseudonymized) out.push("playHere", null);
  out.push("assign", "mark", "note", null);
  if (s.retranscribable && !s.pseudonymized) out.push("retranscribe");
  if (s.selection && !s.pseudonymized) out.push("clip");
  return out;
}
