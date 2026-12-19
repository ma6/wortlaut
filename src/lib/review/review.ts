// Reviewing uncertain words (#58, pure, unit-tested). The app finds every
// `==word==` itself and leads from one to the next; you only decide. The
// time of a word is estimated: its turn's timestamp plus its share of the
// turn's text, up to the next timestamp.

import { parseTimestamp } from "../format";

/** One uncertain place. `from`/`to` include the `==` markers. */
export interface ReviewSpan {
  from: number;
  to: number;
  /** The words between the markers. */
  text: string;
  /** Where to start listening, in seconds; null without timestamps. */
  time: number | null;
}

/** Spans with the same wording, most frequent first. */
export interface SpanGroup {
  key: string;
  text: string;
  /** Indices into the span list, in text order. */
  indices: number[];
}

/** Listening starts this much before the estimated time. */
export const PREROLL_SECONDS = 2;

const UNCERTAIN = /==([^=\n]+)==/g;
const HEAD = /^(?:\*\*.+?\*\* )?\[(\d{2}:\d{2}:\d{2})\][ \t]*$/;

/** Start of a turn plus `ratio` of its length, a little earlier. */
export function estimateTime(
  start: number,
  end: number | null,
  ratio: number,
  preroll = PREROLL_SECONDS,
): number {
  const length = end !== null && end > start ? end - start : 0;
  const clamped = Math.min(1, Math.max(0, ratio));
  return Math.max(start, start + length * clamped - preroll);
}

interface Stamp {
  /** Offset of the text after the head line. */
  offset: number;
  time: number;
}

/** Turn heads with their time and where their text starts. */
function stamps(body: string): Stamp[] {
  const result: Stamp[] = [];
  let offset = 0;
  for (const line of body.split("\n")) {
    const head = HEAD.exec(line.replace(/\r$/, ""));
    const time = head ? parseTimestamp(head[1]) : null;
    if (time !== null) result.push({ offset: offset + line.length + 1, time });
    offset += line.length + 1;
  }
  return result;
}

/** Every uncertain place of a Markdown body, in text order. */
export function uncertainSpans(body: string, duration: number | null): ReviewSpan[] {
  const heads = stamps(body);
  const spans: ReviewSpan[] = [];
  for (const match of body.matchAll(UNCERTAIN)) {
    const from = match.index;
    let turn = -1;
    while (turn + 1 < heads.length && heads[turn + 1].offset <= from) turn++;
    let time: number | null = null;
    if (turn >= 0) {
      const next = heads[turn + 1];
      const textEnd = next ? next.offset : body.length;
      const ratio = (from - heads[turn].offset) / Math.max(1, textEnd - heads[turn].offset);
      time = estimateTime(heads[turn].time, next ? next.time : duration, ratio);
    }
    spans.push({ from, to: from + match[0].length, text: match[1], time });
  }
  return spans;
}

/** The same wording, whatever the case and surrounding punctuation. */
export function spanKey(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "")
    .replace(/\s+/g, " ");
}

/** Groups by wording; most frequent first, then by first appearance. */
export function groupSpans(spans: readonly { text: string }[]): SpanGroup[] {
  const groups = new Map<string, SpanGroup>();
  spans.forEach((span, i) => {
    const key = spanKey(span.text);
    const group = groups.get(key);
    if (group) group.indices.push(i);
    else groups.set(key, { key, text: span.text, indices: [i] });
  });
  return [...groups.values()].sort((a, b) => b.indices.length - a.indices.length || a.indices[0] - b.indices[0]);
}

/**
 * The place to show after the list changed. `at` is where the last
 * decision was; a place that stays (skipped) moves on by one.
 */
export function nextAfter(count: number, at: number, stayed: boolean): number | null {
  if (count === 0) return null;
  const next = stayed ? at + 1 : at;
  return next < count ? next : null;
}
