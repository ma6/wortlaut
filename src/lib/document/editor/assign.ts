// The selection of the formatted text as offsets in its Markdown (#93), so
// both views share `assignTurns`. Two marker characters are put into a copy
// of the document, which is written as Markdown; their places are the offsets.

import type { Node } from "@milkdown/kit/prose/model";
import { TextSelection, type EditorState } from "@milkdown/kit/prose/state";

const FROM = "\uE000";
const TO = "\uE001";

/** Where an offset in the Markdown is in the document it parses to. */
export function docPosition(body: string, offset: number, parse: (markdown: string) => Node | null): number | null {
  const doc = parse(body.slice(0, offset) + FROM + body.slice(offset));
  let found: number | null = null;
  doc?.descendants((node, pos) => {
    const at = node.isText ? (node.text ?? "").indexOf(FROM) : -1;
    if (at >= 0) found = pos + at;
    return found === null;
  });
  return found;
}

export interface MarkdownRange {
  body: string;
  from: number;
  to: number;
}

export function markdownRange(state: EditorState, serialize: (doc: Node) => string): MarkdownRange | null {
  const { doc, schema } = state;
  // "Select all" and selected blocks end outside of any text.
  const { from, to } = TextSelection.between(doc.resolve(state.selection.from), doc.resolve(state.selection.to));
  const tr = state.tr;
  // insertText would replace; insert keeps the marks around the place.
  tr.insert(to, schema.text(TO, doc.resolve(to).marks()));
  tr.insert(from, schema.text(FROM, doc.resolve(from).marks()));
  const marked = serialize(tr.doc);
  const start = marked.indexOf(FROM);
  const end = marked.indexOf(TO);
  if (start < 0 || end < start) return null;
  return { body: marked.replace(FROM, "").replace(TO, ""), from: start, to: from === to ? start : end - 1 };
}
