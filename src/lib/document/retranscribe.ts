// Transcribing a passage again in another language (#60, pure, unit-tested).
// The turns the selection touches are cut out of the recording by their
// timestamps (each runs to the next one), transcribed in the chosen language
// and their text is replaced; the heads stay.

import { parseTimestamp } from "../format";
import type { Token } from "../export/fillers";

/** What the formatted and the source view offer for this. */
export interface PassageTarget {
  current(): string | null;
  selectedTurns(): [number, number] | null;
  replaceBody(markdown: string): void;
}

const HEAD = /^(?:\*\*.+?\*\* )?\[(\d{2}:\d{2}:\d{2})\][ \t]*$/;

export interface TurnSpan {
  /** Start of the turn in seconds, from its head. */
  time: number;
  /** Offsets of the head line in the body. */
  headFrom: number;
  /** The turn's text: after the head line up to the next head, without the blank lines at its end. */
  textFrom: number;
  textTo: number;
}

/** The turns of a Markdown body, in order. */
export function turnSpans(body: string): TurnSpan[] {
  const turns: TurnSpan[] = [];
  let offset = 0;
  const lines = body.split("\n");
  for (const line of lines) {
    const head = HEAD.exec(line.replace(/\r$/, ""));
    const time = head ? parseTimestamp(head[1]) : null;
    if (time !== null) {
      const last = turns.at(-1);
      if (last) last.textTo = offset;
      const textFrom = Math.min(body.length, offset + line.length + 1);
      turns.push({ time, headFrom: offset, textFrom, textTo: body.length });
    }
    offset += line.length + 1;
  }
  for (const turn of turns) {
    while (turn.textTo > turn.textFrom && /\s/.test(body[turn.textTo - 1])) turn.textTo--;
  }
  return turns;
}

/** Indices of the first and last turn between two offsets (a caret is both). */
export function turnsBetween(turns: readonly TurnSpan[], from: number, to: number): [number, number] | null {
  const at = (offset: number) => {
    let i = -1;
    while (i + 1 < turns.length && turns[i + 1].headFrom <= offset) i++;
    return i;
  };
  const first = Math.max(0, at(Math.min(from, to)));
  const last = at(Math.max(from, to));
  return turns.length === 0 || last < 0 ? null : [first, last];
}

/** Start and end of the turns in the recording. */
export function timeRange(
  turns: readonly TurnSpan[],
  first: number,
  last: number,
  duration: number | null,
): { start: number; end: number } | null {
  const start = turns[first]?.time;
  const end = turns[last + 1]?.time ?? duration;
  if (start === undefined || end === null || end <= start) return null;
  return { start, end };
}

/** The words of each turn, by when they start; words before the first turn go to it. */
export function wordsPerTurn<T extends Token & { start?: number }>(
  words: readonly T[],
  turns: readonly TurnSpan[],
  first: number,
  last: number,
): T[][] {
  const groups: T[][] = Array.from({ length: last - first + 1 }, () => []);
  for (const word of words) {
    let k = 0;
    while (k + 1 < groups.length && (word.start ?? 0) >= turns[first + k + 1].time) k++;
    groups[k].push(word);
  }
  return groups;
}

/** The body with the texts of turns `first`… replaced, heads untouched. */
export function replaceTurnTexts(body: string, turns: readonly TurnSpan[], first: number, texts: readonly string[]): string {
  let result = body;
  // From the end, so earlier offsets stay valid.
  for (let k = texts.length - 1; k >= 0; k--) {
    const turn = turns[first + k];
    if (!turn) continue;
    // A head on the last line without a line break: the text needs one.
    const text = turn.textFrom === body.length && !body.endsWith("\n") ? `\n${texts[k]}` : texts[k];
    result = result.slice(0, turn.textFrom) + text + result.slice(turn.textTo);
  }
  return result;
}

/** The languages of the transcript with `added`, the main one first. */
export function withLanguage(languages: readonly string[], main: string | null, added: string): string[] {
  const all = [...(main ? [main] : []), ...languages, added];
  return all.filter((l, i) => all.indexOf(l) === i);
}
