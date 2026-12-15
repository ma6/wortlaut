// Renaming a person in the text: every turn head `**Name** [hh:mm:ss]` at the
// start of a paragraph, as one transaction (one undo step).

import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { boldSafe } from "$lib/export/markdown";
import { unescapeName } from "$lib/names/turns";

const HEAD_LINE = /^\*\*(.+?)\*\*( \[\d{2}:\d{2}:\d{2}\][ \t]*)$/gm;

/** The same in the Markdown source (#42): only the heads, nothing else. */
export function renameSpeakerInMarkdown(body: string, from: string, to: string): string {
  if (from === to || to.trim() === "") return body;
  return body.replace(HEAD_LINE, (line, raw: string, rest: string) =>
    unescapeName(raw) === from ? `**${boldSafe(to)}**${rest}` : line,
  );
}

export function renameSpeakerInDoc(state: EditorState, from: string, to: string): Transaction | null {
  if (from === to) return null;
  const strong = state.schema.marks.strong;
  if (!strong) return null;
  const hits: { start: number; end: number; marks: readonly import("@milkdown/kit/prose/model").Mark[] }[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return node.isBlock;
    const first = node.firstChild;
    const second = node.childCount > 1 ? node.child(1) : null;
    if (
      first?.isText &&
      first.text === from &&
      strong.isInSet(first.marks) &&
      // A head is the name, then a space and a timestamp.
      second?.isText &&
      second.text?.startsWith(" ") &&
      node.childCount > 2 &&
      node.child(2).type.name === "timestamp"
    ) {
      hits.push({ start: pos + 1, end: pos + 1 + first.nodeSize, marks: first.marks });
    }
    return false;
  });
  if (hits.length === 0) return null;
  const tr = state.tr;
  // From the end, so earlier positions stay valid.
  for (const hit of hits.reverse()) {
    if (to.trim() === "") continue;
    tr.replaceWith(hit.start, hit.end, state.schema.text(to, hit.marks));
  }
  return tr.docChanged ? tr : null;
}
