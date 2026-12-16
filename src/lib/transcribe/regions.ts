// Interviews in more than one language (#27, #60, pure, unit-tested): each
// person gets a language, and stretches of speech are detected on their own,
// so a switch of the whole interview or a short passage in another language
// is found too. The recording is cut into regions of one language each;
// whisper then transcribes every region in its own language.

import type { Detection, Segment, SpeakerSegment } from "./types";

/** Mirrors Region in src-tauri/src/transcribe.rs. */
export interface Region {
  start: number;
  end: number;
  language: string;
  prompt?: string | null;
}

/** Shorter stretches go to their neighbour: a quick "okay" is no region. */
export const MIN_REGION_SECONDS = 3;
/** A stretch only changes language when detection is this sure. */
export const SWITCH_CONFIDENCE = 0.8;
/** Short stretches are less reliable: they need more. */
export const SHORT_SWITCH_CONFIDENCE = 0.9;
/** Stretches shorter than this count as short. */
export const SHORT_CHUNK_SECONDS = 8;
/** Stretches are detected from this length on (#60)… */
export const CHUNK_MIN_SECONDS = MIN_REGION_SECONDS;
/** …and are cut at this length, whisper's window. */
export const CHUNK_MAX_SECONDS = 30;
/** Segments of one person closer than this belong to the same stretch. */
const CHUNK_GAP_SECONDS = 1.5;

/** A stretch of one person's speech, detected on its own (#60). */
export interface Chunk {
  start: number;
  end: number;
  speaker: number;
}

/** What each person says, as [start, end] in seconds. */
export function speakerRanges(segments: readonly SpeakerSegment[]): Map<number, [number, number][]> {
  const ranges = new Map<number, [number, number][]>();
  for (const s of segments) {
    if (s.end <= s.start) continue;
    const list = ranges.get(s.speaker) ?? [];
    list.push([s.start, s.end]);
    ranges.set(s.speaker, list);
  }
  return ranges;
}

/** Neighbouring regions of the same language become one. */
export function mergeSame(regions: readonly Region[]): Region[] {
  const result: Region[] = [];
  for (const r of regions) {
    const last = result.at(-1);
    if (last && last.language === r.language) last.end = Math.max(last.end, r.end);
    else result.push({ ...r });
  }
  return result;
}

/**
 * Stretches to detect: consecutive segments of one person, joined while the
 * gaps are short, cut at CHUNK_MAX_SECONDS; shorter than CHUNK_MIN_SECONDS
 * is too little to tell.
 */
export function chunksFor(segments: readonly SpeakerSegment[]): Chunk[] {
  const sorted = segments.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const runs: Chunk[] = [];
  for (const s of sorted) {
    const last = runs.at(-1);
    if (last && last.speaker === s.speaker && s.start - last.end < CHUNK_GAP_SECONDS) last.end = Math.max(last.end, s.end);
    else runs.push({ start: s.start, end: s.end, speaker: s.speaker });
  }
  return runs.flatMap((run) => {
    const length = run.end - run.start;
    if (length < CHUNK_MIN_SECONDS) return [];
    const pieces = Math.ceil(length / CHUNK_MAX_SECONDS);
    const size = length / pieces;
    return Array.from({ length: pieces }, (_, i) => ({
      start: run.start + i * size,
      end: i === pieces - 1 ? run.end : run.start + (i + 1) * size,
      speaker: run.speaker,
    }));
  });
}

/** A block is sure from here on; its stretches need no look of their own. */
export const BLOCK_SURE = 0.95;
/** A block holds one person's speech within this span of time… */
const BLOCK_SPAN_SECONDS = 120;

/**
 * Blocks of stretches to detect first (#60): one person's stretches in time
 * order, joined up to CHUNK_MAX_SECONDS of speech within BLOCK_SPAN_SECONDS.
 * A detection costs the same for 5 s as for 30 s, so most speech is checked
 * in blocks and only unsure blocks stretch by stretch. Indices into `chunks`.
 */
export function blocksFor(chunks: readonly Chunk[]): number[][] {
  const order = chunks.map((_, i) => i).sort((a, b) => chunks[a].start - chunks[b].start);
  const open = new Map<number, { indices: number[]; speech: number; start: number }>();
  const blocks: number[][] = [];
  for (const i of order) {
    const c = chunks[i];
    const length = c.end - c.start;
    const block = open.get(c.speaker);
    if (block && block.speech + length <= CHUNK_MAX_SECONDS && c.end - block.start <= BLOCK_SPAN_SECONDS) {
      block.indices.push(i);
      block.speech += length;
    } else {
      if (block) blocks.push(block.indices);
      open.set(c.speaker, { indices: [i], speech: length, start: c.start });
    }
  }
  for (const block of open.values()) blocks.push(block.indices);
  return blocks.sort((a, b) => chunks[a[0]].start - chunks[b[0]].start);
}

/** Stretches whose block was not sure: they are detected on their own. */
export function unsureChunks(blocks: readonly number[][], detections: readonly (Detection | null)[]): number[] {
  return blocks.flatMap((block, b) => {
    const best = detections[b]?.probabilities[0];
    return block.length > 1 && (!best || best.probability < BLOCK_SURE) ? block : [];
  });
}

/** A detection per stretch: its own if it had one, else its block's. */
export function chunkDetections(
  count: number,
  blocks: readonly number[][],
  blockDetections: readonly (Detection | null)[],
  own: ReadonlyMap<number, Detection | null>,
): (Detection | null)[] {
  const result: (Detection | null)[] = Array.from({ length: count }, () => null);
  blocks.forEach((block, b) => block.forEach((i) => (result[i] = blockDetections[b] ?? null)));
  for (const [i, d] of own) result[i] = d;
  return result;
}

/**
 * The language of each stretch. A sure detection of an input language wins
 * over the person's language. An unsure stretch between two sure ones of the
 * same language takes it, if detection leans that way: a whole interview that
 * switches language should not keep islands of the person's language.
 */
export function chunkLanguages(
  chunks: readonly Chunk[],
  detections: readonly (Detection | null)[],
  languageOf: ReadonlyMap<number, string>,
  allowed: readonly string[],
  fallback: string,
): string[] {
  const sure: (string | null)[] = chunks.map((c, i) => {
    const best = detections[i]?.probabilities[0];
    if (!best || !allowed.includes(best.code)) return null;
    const needed = c.end - c.start < SHORT_CHUNK_SECONDS ? SHORT_SWITCH_CONFIDENCE : SWITCH_CONFIDENCE;
    return best.probability >= needed ? best.code : null;
  });
  return chunks.map((c, i) => {
    if (sure[i]) return sure[i]!;
    const own = languageOf.get(c.speaker) ?? fallback;
    let before: string | null = null;
    for (let k = i - 1; k >= 0 && before === null; k--) before = sure[k];
    let after: string | null = null;
    for (let k = i + 1; k < chunks.length && after === null; k++) after = sure[k];
    const leaning = detections[i]?.probabilities[0]?.code;
    return before && before === after && before !== own && leaning === before ? before : own;
  });
}

/**
 * Regions from 0 to `duration`, one language each. The turns of each person
 * get their language; a boundary lies in the middle of the gap between two
 * languages, so no word is cut off.
 */
export function buildRegions(
  segments: readonly SpeakerSegment[],
  languageOf: ReadonlyMap<number, string>,
  duration: number,
  fallback: string,
): Region[] {
  return regionsOverTime(segments, languageOf, [], [], duration, fallback, []);
}

/**
 * Like `buildRegions`, but the speech inside each detected stretch gets the
 * stretch's language (#60): `detections[i]` belongs to `chunks[i]`.
 */
export function regionsOverTime(
  segments: readonly SpeakerSegment[],
  languageOf: ReadonlyMap<number, string>,
  chunks: readonly Chunk[],
  detections: readonly (Detection | null)[],
  duration: number,
  fallback: string,
  allowed: readonly string[],
): Region[] {
  const languages = chunkLanguages(chunks, detections, languageOf, allowed, fallback);
  // A segment may span several stretches (long ones are cut): it is cut too.
  const pieces = (s: SpeakerSegment): Region[] => {
    const own = languageOf.get(s.speaker) ?? fallback;
    const result: Region[] = [];
    let at = s.start;
    chunks.forEach((c, i) => {
      if (c.speaker !== s.speaker || c.end <= at || c.start >= s.end) return;
      if (c.start > at) result.push({ start: at, end: c.start, language: own });
      const end = Math.min(c.end, s.end);
      result.push({ start: Math.max(at, c.start), end, language: languages[i] });
      at = end;
    });
    if (at < s.end) result.push({ start: at, end: s.end, language: own });
    return result;
  };
  const sorted = segments
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start)
    .flatMap(pieces);
  if (sorted.length === 0) return duration > 0 ? [{ start: 0, end: duration, language: fallback }] : [];

  let runs = mergeSame(sorted);
  runs = absorbShort(runs);

  const regions = runs.map((r) => ({ ...r }));
  for (let i = 1; i < regions.length; i++) {
    const boundary = Math.max(regions[i - 1].start, (runs[i - 1].end + runs[i].start) / 2);
    regions[i - 1].end = boundary;
    regions[i].start = boundary;
  }
  regions[0].start = 0;
  regions[regions.length - 1].end = Math.max(duration, regions[regions.length - 1].end);
  return regions;
}

/** Runs shorter than MIN_REGION_SECONDS join the longer neighbour. */
function absorbShort(runs: Region[]): Region[] {
  let result = runs;
  for (;;) {
    let shortest = -1;
    for (let i = 0; i < result.length; i++) {
      const length = result[i].end - result[i].start;
      if (result.length > 1 && length < MIN_REGION_SECONDS) {
        if (shortest < 0 || length < result[shortest].end - result[shortest].start) shortest = i;
      }
    }
    if (shortest < 0) return result;
    const before = result[shortest - 1];
    const after = result[shortest + 1];
    const length = (r: Region | undefined) => (r ? r.end - r.start : -1);
    const target = length(before) >= length(after) ? before : after;
    const short = result[shortest];
    result = result.map((r) => (r === short ? { ...r, language: target.language } : r));
    result = mergeSame(result);
  }
}

/** The language spoken longest. */
export function mainLanguage(regions: readonly Region[]): string | null {
  const time = new Map<string, number>();
  for (const r of regions) time.set(r.language, (time.get(r.language) ?? 0) + (r.end - r.start));
  let best: string | null = null;
  for (const [language, seconds] of time) if (best === null || seconds > time.get(best)!) best = language;
  return best;
}

/** Regions of `next` that were not transcribed like this before. */
export function changedRegions(previous: readonly Region[], next: readonly Region[]): Region[] {
  return next.filter(
    (n) => !previous.some((p) => p.language === n.language && p.start <= n.start + 0.01 && p.end >= n.end - 0.01),
  );
}

/** Drops the segments inside the changed regions and adds their new ones, in order. */
export function replaceSegments(
  segments: readonly Segment[],
  changed: readonly Region[],
  replacement: readonly Segment[],
): Segment[] {
  const inside = (s: Segment) => {
    const middle = (s.start + s.end) / 2;
    return changed.some((r) => middle >= r.start && middle < r.end);
  };
  return [...segments.filter((s) => !inside(s)), ...replacement].sort((a, b) => a.start - b.start);
}
