// A passage of the recording as a clip (#103, pure, unit-tested): start and
// end from the selection. Times within a turn are estimated from the place
// in its text, so the dialog lets you listen and adjust before saving.

import { formatTimestamp } from "../format";
import { turnSpans } from "../document/retranscribe";
import { estimateTime } from "../review/review";
import { fileStem } from "../export/markdown";

/** A little air around the words, so a clip does not start mid-syllable. */
export const MARGIN_SECONDS = 0.5;
/** The step of the buttons that move start and end. */
export const NUDGE_SECONDS = 0.5;

export interface ClipRange {
  start: number;
  end: number;
}

/** The time at an offset of the body; null before the first turn. */
function timeAt(body: string, offset: number, duration: number | null): number | null {
  const turns = turnSpans(body);
  let i = -1;
  while (i + 1 < turns.length && turns[i + 1].headFrom <= offset) i++;
  if (i < 0) return null;
  const turn = turns[i];
  const next = turns[i + 1]?.time ?? duration;
  const ratio = (offset - turn.textFrom) / Math.max(1, turn.textTo - turn.textFrom);
  return estimateTime(turn.time, next, ratio, 0);
}

/** Start and end of the selection; null without timestamps or words. */
export function clipRange(body: string, from: number, to: number, duration: number | null): ClipRange | null {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const start = timeAt(body, a, duration);
  const end = timeAt(body, b, duration);
  if (start === null || end === null) return null;
  const limit = duration ?? Number.POSITIVE_INFINITY;
  const range = { start: Math.max(0, start - MARGIN_SECONDS), end: Math.min(limit, end + MARGIN_SECONDS) };
  return range.end > range.start ? range : null;
}

/** "interview-p07-00-12-34.m4a" next to the transcript. */
export function clipPath(mdPath: string, start: number, video: boolean): string {
  const cut = Math.max(mdPath.lastIndexOf("/"), mdPath.lastIndexOf("\\"));
  const stamp = formatTimestamp(start).replaceAll(":", "-");
  return `${mdPath.slice(0, cut + 1)}${fileStem(mdPath)}-${stamp}.${video ? "mp4" : "m4a"}`;
}

/** "12.3" as seconds with one decimal; "00:12:34.5" for the fields. */
export function formatClipTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  return `${formatTimestamp(Math.floor(tenths / 10))}.${tenths % 10}`;
}

/** "00:12:34.5", "12:34", "754.5" or "754,5" back to seconds; null if unreadable. */
export function parseClipTime(text: string): number | null {
  const value = text.trim().replace(",", ".");
  const m = /^(?:(?:(\d+):)?(\d{1,2}):)?(\d+(?:\.\d+)?)$/.exec(value);
  if (!m) return null;
  const [, h, min, s] = m;
  return Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s);
}
