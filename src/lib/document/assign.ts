// Giving a turn, or the selected part of one, to another person (#93, pure,
// unit-tested). The speaker separation mixes up similar voices; renaming a
// head would rename that person everywhere. Works on the Markdown body, so
// the formatted and the source view give the same result.

import { boldSafe } from "../export/markdown";
import { formatTimestamp } from "../format";
import { HEAD, unescapeName } from "../names/turns";
import { estimateTime } from "../review/review";
import { turnSpans, turnsBetween, type TurnSpan } from "./retranscribe";

/** Speaking time that went from one person to another, in seconds. */
export interface Moved {
  from: string;
  to: string;
  seconds: number;
}

export interface Assignment {
  body: string;
  moved: Moved[];
  /** Who has the text now. */
  name: string;
  /** Where the cursor goes: to the place of the split, or where it was in a whole turn. */
  caret: number;
}

export type Direction = "previous" | "next";
/** A person by name, or whoever speaks before or after (#94). */
export type Target = { name: string } | { towards: Direction };
/** Why nothing was assigned. */
export type Problem = "noTurn" | "noPrevious" | "noNext" | "nothing";

interface NamedTurn extends TurnSpan {
  name: string | null;
  /** The name as written in the head, with its escapes. */
  raw: string | null;
}

function namedTurns(body: string): NamedTurn[] {
  return turnSpans(body).map((turn) => {
    const end = body.indexOf("\n", turn.headFrom);
    const line = body.slice(turn.headFrom, end < 0 ? body.length : end).replace(/\r$/, "");
    const raw = HEAD.exec(line)?.[1] ?? null;
    return { ...turn, raw, name: raw === null ? null : unescapeName(raw) };
  });
}

/** Every head with its person and time; changes when a turn changes hands. */
export function headSignature(body: string): string {
  return JSON.stringify(namedTurns(body).map((t) => [t.name, t.time]));
}

/** The people of the turns a selection touches; null outside of any turn. */
export function speakersBetween(body: string, from: number, to: number): string[] | null {
  const turns = namedTurns(body);
  const touched = turnsBetween(turns, from, to);
  if (!touched) return null;
  const names = turns.slice(touched[0], touched[1] + 1).flatMap((t) => (t.name === null ? [] : [t.name]));
  return [...new Set(names)];
}

/** Units that must not be cut: notes, uncertain words, brackets, links, bold, italic, code. */
const UNITS =
  /<!--[\s\S]*?-->|==[^=\n]+==|\[[^\]\n]*\](?:\([^)\n]*\))?|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|(?<!\w)_[^_\n]+_(?!\w)|`[^`\n]+`/g;
const ONLY_PAUSES = /^(?:\s|\[[Pp]ause [^\]\n]+\])*$/;
const LEADING_NOTES = /^(?:\s*<!--[\s\S]*?-->)+/;

/**
 * The selection within one turn's text, grown to whole words and units;
 * null when nothing is left. A note never starts a paragraph (it would
 * become an HTML block), and a pause alone is nobody's turn.
 */
function grow(text: string, from: number, to: number): [number, number] | null {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  if (from >= to) return null;
  const units = [...text.matchAll(UNITS)].map((m) => [m.index, m.index + m[0].length]);
  for (let before = -1; before !== to - from; ) {
    before = to - from;
    while (from > 0 && !/\s/.test(text[from - 1])) from--;
    while (to < text.length && !/\s/.test(text[to])) to++;
    for (const [start, end] of units) {
      if (start < from && end > from) from = start;
      if (start < to && end > to) to = end;
    }
  }
  if (ONLY_PAUSES.test(text.slice(0, from))) from = 0;
  else {
    from += LEADING_NOTES.exec(text.slice(from, to))?.[0].length ?? 0;
    while (from < to && /\s/.test(text[from])) from++;
  }
  to += LEADING_NOTES.exec(text.slice(to))?.[0].length ?? 0;
  if (text.slice(to).trim() === "") to = text.length;
  return from < to ? [from, to] : null;
}

/** Text that now starts a line: no list, heading or quote by accident. */
function lineSafe(text: string): string {
  return text.replace(/^(?=[-+*>]\s|#{1,6}\s)/, "\\").replace(/^1(?=[.)]\s)/, "1\\");
}

/**
 * Gives what is between two offsets to `name`. A caret (from = to) means the
 * whole turn. A partly selected turn is split; the new times are estimated
 * by the share of the text. A split-off part joins the turn next to it when
 * that one is `name`'s already; whole turns are never joined, so several
 * swapped turns can be corrected one by one. Null when nothing changes.
 */
export function assignTurns(
  body: string,
  from: number,
  to: number,
  name: string,
  duration: number | null,
): Assignment | null {
  const turns = namedTurns(body);
  const touched = turnsBetween(turns, from, to);
  if (!touched) return null;
  [from, to] = [Math.min(from, to), Math.max(from, to)];
  const [first, last] = touched;
  const nl = body.includes("\r\n") ? "\r\n" : "\n";
  const raw = turns.find((t) => t.name === name)?.raw ?? boldSafe(name);
  const head = (who: string | null, time: number) =>
    `${who === null ? "" : `**${who}** `}[${formatTimestamp(time)}]${nl}`;

  // A caret, or a selection inside a head: the whole turn.
  const whole = from === to || (first === last && to <= turns[first].textFrom);
  const edits: { from: number; to: number; text: string }[] = [];
  const moved: Moved[] = [];
  /** The cursor, counted from the end: nothing after the last edit changes. */
  let fromEnd = 0;

  for (let i = first; i <= last; i++) {
    const turn = turns[i];
    if (turn.name === name) continue;
    const text = body.slice(turn.textFrom, turn.textTo);
    const end = turns[i + 1]?.time ?? duration;
    const at = (offset: number) => Math.floor(estimateTime(turn.time, end, offset / Math.max(1, text.length), 0));
    const move = (start: number, stop: number) => {
      if (turn.name !== null && stop > start) moved.push({ from: turn.name, to: name, seconds: stop - start });
    };

    let part: [number, number] | null = [0, text.length];
    if (!whole) {
      const start = Math.max(0, from - turn.textFrom);
      const stop = Math.min(text.length, to - turn.textFrom);
      part = start < stop ? grow(text, start, stop) : null;
      if (!part) continue;
    }
    const [start, stop] = part;

    if (start === 0 && stop === text.length) {
      const stamp = body.indexOf("[", turn.headFrom + (turn.raw === null ? 0 : turn.raw.length + 4));
      edits.push({ from: turn.headFrom, to: stamp, text: `**${raw}** ` });
      move(turn.time, end ?? turn.time);
      fromEnd = body.length - Math.min(turn.textTo, Math.max(turn.textFrom, to));
      continue;
    }

    const before = text.slice(0, start).trimEnd();
    const chosen = text.slice(start, stop);
    const after = text.slice(stop).trimStart();
    const previous = turns[i - 1];
    const next = turns[i + 1];
    move(at(start), after ? at(stop) : (end ?? at(stop)));

    if (!before && previous?.name === name) {
      // Start of the turn → end of the one before.
      const gap = previous.textTo > previous.textFrom ? " " : "";
      const separator = body.slice(previous.textTo, turn.headFrom);
      edits.push({
        from: previous.textTo,
        to: turn.textTo,
        text: gap + chosen + separator + head(turn.raw, at(stop)) + lineSafe(after),
      });
    } else if (!after && next?.name === name) {
      // End of the turn → start of the one after, which begins earlier now.
      const separator = body.slice(turn.textTo, next.headFrom);
      const gap = next.textTo > next.textFrom ? " " : "";
      edits.push({
        from: turn.textFrom,
        to: next.textFrom,
        text: before + separator + head(next.raw, at(start)) + lineSafe(chosen) + gap,
      });
    } else {
      const parts = [
        ...(before ? [head(turn.raw, turn.time) + before] : []),
        head(raw, at(start)) + (before ? lineSafe(chosen) : chosen),
        ...(after ? [head(turn.raw, at(stop)) + lineSafe(after)] : []),
      ];
      edits.push({ from: turn.headFrom, to: turn.textTo, text: parts.join(nl + nl) });
    }
    const edit = edits[edits.length - 1];
    const head0 = edit.from === turn.headFrom ? head(turn.raw, turn.time).length : 0;
    const split = after ? lineSafe(after).length : edit.text.length - head0 - before.length;
    fromEnd = body.length - edit.to + split;
  }
  if (edits.length === 0) return null;
  let result = body;
  // From the end, so earlier offsets stay valid.
  for (const edit of edits.reverse()) result = result.slice(0, edit.from) + edit.text + result.slice(edit.to);
  return { body: result, moved, name, caret: result.length - fromEnd };
}

/**
 * What ⌥⌘↑ and ⌥⌘↓ mean (#94): the selection, or without one everything in
 * the turn before or after the cursor, goes to the nearest other person in
 * that direction. With the cursor in the head or at the very start it is
 * the whole turn (from = to, as for `assignTurns`).
 */
export function towards(
  body: string,
  from: number,
  to: number,
  direction: Direction,
): { from: number; to: number; name: string } | Problem {
  const turns = namedTurns(body);
  const touched = turnsBetween(turns, from, to);
  if (!touched) return "noTurn";
  const [first, last] = touched;
  const own = turns[direction === "previous" ? first : last].name;
  const others = direction === "previous" ? turns.slice(0, first).reverse() : turns.slice(last + 1);
  const name = others.find((t) => t.name !== null && t.name !== own)?.name;
  if (name == null) return direction === "previous" ? "noPrevious" : "noNext";
  if (from !== to) return { from, to, name };

  const { textFrom, textTo } = turns[first];
  const atStart = from <= textFrom || ONLY_PAUSES.test(body.slice(textFrom, from));
  if (atStart) return { from, to, name };
  const atEnd = body.slice(from, textTo).trim() === "";
  if (direction === "next") return atEnd ? "nothing" : { from, to: textTo, name };
  return atEnd ? { from, to, name } : { from: textFrom, to: from, name };
}

/** Both ways to assign, for both views. */
export function assignTo(
  body: string,
  from: number,
  to: number,
  target: Target,
  duration: number | null,
): Assignment | Problem {
  const goal = "name" in target ? { from, to, name: target.name } : towards(body, from, to, target.towards);
  if (typeof goal === "string") return goal;
  return assignTurns(body, goal.from, goal.to, goal.name, duration) ?? "nothing";
}

/** The next free "Person n"; `label` writes the name for a number. */
export function newPersonName(names: readonly string[], label: (number: number) => string): string {
  let number = names.length + 1;
  while (names.includes(label(number))) number++;
  return label(number);
}
