// What happens to whisper's output before it becomes a transcript (pure,
// unit-tested): sentences it makes up in silence (#73), its own way of
// writing sounds turned into our marks (#71), then the profile's
// replacements (#59).

import type { Locale } from "../i18n/index.svelte";
import { markText, spokenMark } from "./marks";
import { applyReplacements, type Replacement } from "./replace";
import type { Segment, Transcript, Word } from "./types";

export interface CleanOptions {
  replacements: readonly Replacement[];
  /** Language of the interface: marks are written in it. */
  locale: Locale;
}

export function cleanTranscript(transcript: Transcript, options: CleanOptions): Transcript {
  return applyReplacements(normalizeMarks(dropMadeUp(transcript), options.locale), options.replacements);
}

// --- Made up in silence (#73) ----------------------------------------------

/**
 * Credits from the subtitles whisper learnt from. Said in an interview as a
 * whole segment, they are never real: the segment goes.
 */
const CREDITS: readonly RegExp[] = [
  /^untertitel (im auftrag|des|der|von|by)\b/,
  /^untertitelung\b/,
  /\bamara ?org\b/,
  /^subtitles (by|created by|made by)\b/,
  /^copyright (wdr|swr|zdf|ard|ndr|br|mdr|hr)\b/,
  /^(wdr|swr|zdf|ard|ndr|mdr) (für funk )?\d{4}$/,
];

/**
 * Endings of videos. People do say these, so only when whisper itself
 * thinks there was no speech; then the words are marked uncertain and the
 * review (#58) leads to them.
 */
const ENDINGS = new Set([
  "vielen dank fürs zuschauen",
  "danke fürs zuschauen",
  "vielen dank für ihre aufmerksamkeit",
  "bis zum nächsten mal",
  "tschüss",
  "danke",
  "vielen dank",
  "thank you for watching",
  "thanks for watching",
  "thank you",
  "thanks",
  "bye",
  "see you next time",
]);

/** Above this, whisper thinks the segment holds no speech. */
export const NO_SPEECH = 0.6;

function normalized(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isCredit(text: string): boolean {
  const n = normalized(text);
  return n !== "" && CREDITS.some((p) => p.test(n));
}

export function isEnding(segment: Segment): boolean {
  return segment.noSpeechProbability >= NO_SPEECH && ENDINGS.has(normalized(segment.text));
}

/** Credits removed (counted in `removed`), endings in silence marked uncertain. */
export function dropMadeUp(transcript: Transcript): Transcript {
  let removed = 0;
  const segments: Segment[] = [];
  for (const segment of transcript.segments) {
    if (isCredit(segment.text)) {
      removed++;
      continue;
    }
    segments.push(isEnding(segment) ? { ...segment, words: segment.words.map((w) => ({ ...w, probability: 0 })) } : segment);
  }
  if (removed === 0 && segments.every((s, i) => s === transcript.segments[i])) return transcript;
  return { ...transcript, segments, ...(removed > 0 ? { removed: (transcript.removed ?? 0) + removed } : {}) };
}

// --- Sounds as marks (#71) -------------------------------------------------

const CLOSE: Record<string, string> = { "(": ")", "[": "]", "*": "*" };
const IN_TEXT = /([([*])([^()[\]*\n]{1,40})([)\]*])/g;

/** "(lacht)", "[LAUGHTER]", "*seufzt*" become "[lacht]" or "[laughs]"; other brackets stay. */
export function normalizeMarks(transcript: Transcript, locale: Locale): Transcript {
  let changed = false;
  const segments = transcript.segments.map((segment) => {
    const text = segment.text.replace(IN_TEXT, (match, open: string, inner: string, close: string) => {
      const mark = CLOSE[open] === close ? spokenMark(inner) : null;
      return mark ? markText(mark, locale) : match;
    });
    const words = markWords(segment.words, locale);
    if (text === segment.text && words === segment.words) return segment;
    changed = true;
    return { ...segment, text, words };
  });
  return changed ? { ...transcript, segments } : transcript;
}

/** Up to this many words between the brackets. */
const MAX_WORDS = 4;

function markWords(words: Word[], locale: Locale): Word[] {
  const out: Word[] = [];
  let changed = false;
  let i = 0;
  while (i < words.length) {
    const found = markAt(words, i, locale);
    if (found) {
      out.push(found.word);
      i = found.next;
      changed = true;
    } else {
      out.push(words[i]);
      i++;
    }
  }
  return changed ? out : words;
}

function markAt(words: readonly Word[], i: number, locale: Locale): { word: Word; next: number } | null {
  const first = words[i].text.trimStart();
  const open = first[0];
  const close = open ? CLOSE[open] : undefined;
  if (!close) return null;
  for (let j = i; j < Math.min(words.length, i + MAX_WORDS); j++) {
    const joined = words
      .slice(i, j + 1)
      .map((w) => w.text.trim())
      .join(" ");
    // The closing bracket, maybe followed by punctuation: "(lacht)."
    const end = new RegExp(`\\${close}([.,;:!?…]*)$`).exec(joined);
    if (!end || end.index === 0) continue;
    const mark = spokenMark(joined.slice(1, end.index));
    if (!mark) return null;
    return {
      word: { start: words[i].start, end: words[j].end, text: `${markText(mark, locale)}${end[1]}`, probability: 1 },
      next: j + 1,
    };
  }
  return null;
}
