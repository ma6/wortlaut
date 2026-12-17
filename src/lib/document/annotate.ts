// Inserting marks (#71) and notes (#72) into the text (pure, unit-tested):
// the spaces around them, so "Ja[lacht]genau" never happens.

/** `insert` with a space before or after where the neighbouring text needs one. */
export function spaced(before: string, after: string, insert: string): string {
  const lead = before !== "" && !/\s$/.test(before) ? " " : "";
  const trail = after !== "" && !/^[\s.,;:!?…)\]]/.test(after) ? " " : "";
  return `${lead}${insert}${trail}`;
}

// --- Work notes (#72) ------------------------------------------------------

/** `<!-- text -->` anywhere in a body. */
export const COMMENT = /<!--([\s\S]*?)-->/g;

/** A note as one line that cannot end the comment early. */
export function noteText(text: string): string {
  return text.replace(/\s+/g, " ").replace(/-{2,}/g, "–").trim();
}

export function commentOf(text: string): string {
  return `<!-- ${noteText(text)} -->`;
}

/** The notes of a body, in text order. */
export function notesIn(body: string): { from: number; to: number; text: string }[] {
  return [...body.matchAll(COMMENT)].map((m) => ({
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
    text: m[1].trim(),
  }));
}

/** The body without notes, for plain text, subtitles and the pseudonymised copy. */
export function withoutNotes(body: string): string {
  return body.replace(/[ \t]*<!--[\s\S]*?-->/g, "");
}

/**
 * Where a note may go (#72). A line that starts with `<!--` is an HTML block
 * in Markdown and would split the paragraph, and a turn head must end with
 * its time: so not in a head line, and not at the start of a line but after
 * its first word.
 */
export function notePlace(text: string, pos: number, isHead: (line: string, index: number) => boolean): number {
  let lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  const lineEnd = (() => {
    const i = text.indexOf("\n", pos);
    return i < 0 ? text.length : i;
  })();
  const index = text.slice(0, lineStart).split("\n").length - 1;
  if (isHead(text.slice(lineStart, lineEnd), index)) {
    if (lineEnd >= text.length) return pos;
    pos = lineEnd + 1;
    lineStart = pos;
  }
  if (text.slice(lineStart, pos).trim() === "") {
    const first = /^[ \t]*[^\s]+/.exec(text.slice(lineStart));
    if (first) return lineStart + first[0].length;
  }
  return pos;
}
