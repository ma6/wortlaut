// Renaming a person in the text: every turn head `**Name** [hh:mm:ss]` at the
// start of a paragraph, as one transaction (one undo step).

import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { boldSafe } from "$lib/export/markdown";
import { HEAD, unescapeName } from "$lib/names/turns";
import { speakerHeads } from "./speakers";

const HEAD_LINE = /^\*\*(.+?)\*\*( \[\d{2}:\d{2}:\d{2}\][ \t]*)$/gm;

/** The same in the Markdown source (#42): only the heads, nothing else. */
export function renameSpeakerInMarkdown(body: string, from: string, to: string): string {
  if (from === to || to.trim() === "") return body;
  return body.replace(HEAD_LINE, (line, raw: string, rest: string) =>
    unescapeName(raw) === from ? `**${boldSafe(to)}**${rest}` : line,
  );
}

export function renameSpeakerInDoc(state: EditorState, from: string, to: string): Transaction | null {
  if (from === to || to.trim() === "") return null;
  const hits = speakerHeads(state.doc).filter((h) => h.name === from);
  if (hits.length === 0) return null;
  const tr = state.tr;
  // From the end, so earlier positions stay valid.
  for (const hit of hits.reverse()) tr.replaceWith(hit.from, hit.to, state.schema.text(to, hit.marks));
  return tr.docChanged ? tr : null;
}

/** The line of the caret in the source (#47): its number and, for a turn head, the name. */
export function headLineAt(text: string, caret: number): { line: number; name: string | null } {
  const before = text.slice(0, caret);
  const line = before.split("\n").length - 1;
  return { line, name: headNameOfLine(text.split("\n")[line] ?? "") };
}

/** The name in a turn head line, or null for any other line. */
export function headNameOfLine(line: string): string | null {
  const m = HEAD.exec(line.replace(/\r$/, ""));
  return m ? unescapeName(m[1]) : null;
}

/** A turn head whose name was emptied (`**** [00:01:02]`). */
export function isEmptiedHeadLine(line: string): boolean {
  return /^\*\*\s*\*\* \[\d{2}:\d{2}:\d{2}\][ \t]*\r?$/.test(line);
}

/** Puts a name into the given line of the source, keeping the timestamp. */
export function setHeadName(text: string, line: number, name: string): string {
  const lines = text.split("\n");
  const current = lines[line];
  if (current === undefined) return text;
  lines[line] = current.replace(/^\*\*.*?\*\*(?= \[)/, `**${boldSafe(name)}**`);
  return lines.join("\n");
}
