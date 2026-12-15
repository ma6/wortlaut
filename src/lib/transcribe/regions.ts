// Interviews in more than one language (#27, pure, unit-tested): each person
// gets a language, and the recording is cut into regions of one language
// each. Whisper then transcribes every region in its own language.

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
/** Regions this long are checked again, in case a person switches language. */
export const RECHECK_SECONDS = 20;
/** A region only changes language when detection is this sure. */
export const SWITCH_CONFIDENCE = 0.8;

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
  const sorted = segments
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start)
    .map((s) => ({ start: s.start, end: s.end, language: languageOf.get(s.speaker) ?? fallback }));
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

/** Regions worth a second look. */
export function regionsToRecheck(regions: readonly Region[]): number[] {
  return regions.flatMap((r, i) => (r.end - r.start >= RECHECK_SECONDS ? [i] : []));
}

/**
 * Takes over a detected language where detection is sure and the language is
 * one of the input languages. `detections[i]` belongs to `regions[i]`.
 */
export function applyDetections(
  regions: readonly Region[],
  detections: ReadonlyMap<number, Detection | null>,
  allowed: readonly string[],
): Region[] {
  return mergeSame(
    regions.map((r, i) => {
      const best = detections.get(i)?.probabilities[0];
      return best && best.code !== r.language && allowed.includes(best.code) && best.probability >= SWITCH_CONFIDENCE
        ? { ...r, language: best.code }
        : r;
    }),
  );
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
