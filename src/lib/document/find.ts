// Find and replace in the transcript text (#96, pure, unit-tested). A
// match is found everywhere, but one that touches a turn head, a timestamp,
// a pause, a mark or a work note is never replaced: names and times stay
// intact, and renaming a person is done in the head itself (#47).

export interface FindOptions {
  /** Upper and lower case must match. */
  caseSensitive: boolean;
}

export interface Range {
  from: number;
  to: number;
}

export interface Match extends Range {
  /** Touches a part that replacing must not change. */
  locked: boolean;
}

/** Where the search stands, for the find bar. */
export interface FindResult {
  count: number;
  /** Index of the current match; null without one. */
  index: number | null;
}

/** After replacing: how many were replaced (0 for a match in a head). */
export interface ReplaceResult extends FindResult {
  replaced: number;
}

export const NO_RESULT: FindResult = { count: 0, index: null };

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Plain-text matches of `query` in `text`, not overlapping. Case folding
 * with the `u` flag keeps every match as long as the query.
 */
export function findIn(text: string, query: string, options: FindOptions): Range[] {
  if (query === "") return [];
  const pattern = new RegExp(escape(query), options.caseSensitive ? "gu" : "giu");
  return [...text.matchAll(pattern)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }));
}

const HEAD_LINE = /^(?:\*\*.+?\*\* )?\[\d{2}:\d{2}:\d{2}\][ \t]*$/gm;
/** Timestamps, pauses, marks and placeholders (as in syntax.ts), and notes. */
const TOKENS = /\[\d{2}:\d{2}:\d{2}\]|\[[Pp]ause [^\]\n]+\]|\[[^\]\n[]{1,60}\](?![([:])|<!--[\s\S]*?-->/g;

/** The parts of a Markdown body that replacing leaves alone. */
export function lockedRanges(markdown: string): Range[] {
  const ranges: Range[] = [];
  for (const pattern of [HEAD_LINE, TOKENS]) {
    for (const m of markdown.matchAll(pattern)) {
      ranges.push({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length });
    }
  }
  return ranges.sort((a, b) => a.from - b.from);
}

/** True if the two ranges share at least one character. */
export function overlaps(a: Range, b: Range): boolean {
  return a.from < b.to && b.from < a.to;
}

/** Matches in a Markdown body, each one marked if it must not be replaced. */
export function markdownMatches(markdown: string, query: string, options: FindOptions): Match[] {
  const locked = lockedRanges(markdown);
  return findIn(markdown, query, options).map((r) => ({ ...r, locked: locked.some((l) => overlaps(l, r)) }));
}

/** The body with every replaceable match replaced; locked ones stay. */
export function replaceMatches(markdown: string, matches: readonly Match[], replacement: string): string {
  let out = markdown;
  for (const m of [...matches].sort((a, b) => b.from - a.from)) {
    if (!m.locked) out = out.slice(0, m.from) + replacement + out.slice(m.to);
  }
  return out;
}

/** The first match at or after `pos`, wrapping round to the first one. */
export function matchFrom(matches: readonly Range[], pos: number): number | null {
  if (matches.length === 0) return null;
  const i = matches.findIndex((m) => m.from >= pos);
  return i < 0 ? 0 : i;
}

/** The next (+1) or previous (−1) index, wrapping round. */
export function step(index: number | null, count: number, direction: 1 | -1): number | null {
  if (count === 0) return null;
  if (index === null) return direction === 1 ? 0 : count - 1;
  return (index + direction + count) % count;
}
