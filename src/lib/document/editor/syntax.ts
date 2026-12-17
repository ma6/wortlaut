// Transcript syntax for Milkdown: timestamps `[00:12:34]`, pauses
// `[Pause 6 s]`, uncertain words `==word==` and other bracketed notes such
// as placeholders from pseudonymising (`[Firma]`, #12). Without these, remark would
// escape the brackets (`\[00:12:34]`) when a block is written again.

import { $markSchema, $nodeSchema, $remark } from "@milkdown/kit/utils";
import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { markOf } from "../../transcribe/marks";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  [key: string]: unknown;
}

const TOKENS = /\[(\d{2}:\d{2}:\d{2})\]|\[([Pp]ause [^\]\n]+)\]|==([^=\n]+)==|\[([^\]\n[]{1,60})\](?![([:])/g;

/** Splits one text value into text, timestamp, pause and uncertain nodes. */
export function splitText(value: string): MdNode[] {
  const out: MdNode[] = [];
  let last = 0;
  for (const m of value.matchAll(TOKENS)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ type: "text", value: value.slice(last, at) });
    if (m[1]) out.push({ type: "timestamp", value: m[1] });
    else if (m[2]) out.push({ type: "pause", value: m[2] });
    else if (m[4]) out.push({ type: "note", value: m[4] });
    else out.push({ type: "uncertain", children: [{ type: "text", value: m[3] }] });
    last = at + m[0].length;
  }
  if (last === 0) return [{ type: "text", value }];
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

/** An inline `<!-- note -->` (#72); other HTML stays HTML. */
const INLINE_COMMENT = /^<!--([\s\S]*?)-->$/;

function transform(node: MdNode): void {
  if (!node.children) return;
  // Code keeps its text as it is.
  if (node.type === "inlineCode" || node.type === "code") return;
  const inline = node.type === "paragraph" || node.type === "heading" || node.type === "strong" || node.type === "emphasis";
  node.children = node.children.flatMap((child) => {
    if (child.type === "text" && typeof child.value === "string") return splitText(child.value);
    const comment = inline && child.type === "html" ? INLINE_COMMENT.exec(child.value ?? "") : null;
    if (comment) return [{ type: "comment", value: comment[1].trim() }];
    transform(child);
    return [child];
  });
}

/**
 * Timestamps and pauses are written as they were. `peek` tells the text
 * before them that no "[" follows; otherwise a line break right before one
 * would be written as a space (a line starting with "[" could begin a link
 * definition, which ours never do).
 */
const bracketed = Object.assign((node: MdNode) => `[${node.value ?? ""}]`, { peek: () => "_" });

export const remarkTranscript = $remark("remarkTranscript", () =>
  function (this: unknown) {
    const data = (this as { data: () => { toMarkdownExtensions?: unknown[] } }).data();
    data.toMarkdownExtensions ??= [];
    data.toMarkdownExtensions.push({
      handlers: {
        timestamp: bracketed,
        pause: bracketed,
        note: bracketed,
        comment: Object.assign((node: MdNode) => `<!-- ${node.value ?? ""} -->`, { peek: () => "<" }),
        uncertain(
          node: MdNode,
          _parent: unknown,
          state: { containerPhrasing: (n: MdNode, info: unknown) => string },
          info: unknown,
        ) {
          return `==${state.containerPhrasing(node, info)}==`;
        },
      },
    });
    return (tree: object) => transform(tree as MdNode);
  },
);

type TextHandler = (node: MdNode, parent: unknown, state: unknown, info: unknown) => string;

/**
 * For `.config()` of every editor of transcripts: `#tag` at the start of a
 * line is no heading (that needs a space), so it stays as typed instead of
 * becoming `\#tag` (#71). Milkdown's own text handler wins over remark
 * extensions, so this wraps it.
 */
export function configureTranscript(ctx: Ctx): void {
  ctx.update(remarkStringifyOptionsCtx, (options) => {
    const handlers = (options.handlers ?? {}) as Record<string, TextHandler>;
    const text = handlers.text;
    if (!text) return options;
    return {
      ...options,
      handlers: {
        ...handlers,
        text: (node: MdNode, parent: unknown, state: unknown, info: unknown) =>
          text(node, parent, state, info).replace(/(^|\n)\\#(?=[^\s#\\])/g, "$1#"),
      },
    } as typeof options;
  });
}

/** `[00:12:34]`: one unit in the editor, written back as it was. */
export const timestampSchema = $nodeSchema("timestamp", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  attrs: { value: { default: "00:00:00", validate: "string" } },
  toDOM: (node) => ["span", { class: "timestamp", "data-type": "timestamp" }, `[${node.attrs.value}]`],
  parseDOM: [
    {
      tag: 'span[data-type="timestamp"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).textContent?.replace(/[[\]]/g, "") ?? "00:00:00" }),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === "timestamp",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value as string });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "timestamp",
    // Our own handler writes it verbatim, so the brackets are not escaped.
    runner: (state, node) => {
      state.addNode("timestamp", undefined, node.attrs.value as string);
    },
  },
}));

/** `[Pause 6 s]` from #11, kept as one unit. */
export const pauseSchema = $nodeSchema("pause", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  attrs: { value: { default: "Pause", validate: "string" } },
  toDOM: (node) => ["span", { class: "pause", "data-type": "pause" }, `[${node.attrs.value}]`],
  parseDOM: [
    {
      tag: 'span[data-type="pause"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).textContent?.replace(/[[\]]/g, "") ?? "Pause" }),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === "pause",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value as string });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "pause",
    runner: (state, node) => {
      state.addNode("pause", undefined, node.attrs.value as string);
    },
  },
}));

/** `[Firma]`, `[lacht]`: a note or placeholder in brackets, kept as written. */
export const noteSchema = $nodeSchema("note", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  attrs: { value: { default: "", validate: "string" } },
  // A transcription mark (#71) looks a little different from a placeholder.
  toDOM: (node) => [
    "span",
    { class: markOf(String(node.attrs.value)) ? "note note--mark" : "note", "data-type": "note" },
    `[${node.attrs.value}]`,
  ],
  parseDOM: [
    {
      tag: 'span[data-type="note"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).textContent?.replace(/^\[|\]$/g, "") ?? "" }),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === "note",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value as string });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "note",
    runner: (state, node) => {
      state.addNode("note", undefined, node.attrs.value as string);
    },
  },
}));

/** `<!-- nochmal reinhören -->`: a work note (#72), invisible in other Markdown apps. */
export const commentSchema = $nodeSchema("comment", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  attrs: { value: { default: "", validate: "string" } },
  toDOM: (node) => [
    "span",
    { class: "comment", "data-type": "comment", title: String(node.attrs.value) },
    String(node.attrs.value),
  ],
  parseDOM: [
    {
      tag: 'span[data-type="comment"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).textContent ?? "" }),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === "comment",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value as string });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "comment",
    runner: (state, node) => {
      state.addNode("comment", undefined, node.attrs.value as string);
    },
  },
}));

/** `==word==`: a word the recognition was unsure about (#11). */
export const uncertainSchema = $markSchema("uncertain", () => ({
  parseDOM: [{ tag: "mark" }],
  toDOM: () => ["mark", { class: "uncertain" }],
  parseMarkdown: {
    match: (node) => node.type === "uncertain",
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.next(node.children);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === "uncertain",
    runner: (state, mark) => {
      state.withMark(mark, "uncertain");
    },
  },
}));

export const transcriptSyntax = [
  remarkTranscript,
  timestampSchema,
  pauseSchema,
  noteSchema,
  commentSchema,
  uncertainSchema,
].flat();
