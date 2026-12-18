// A transcript as parts for other tools (#75–#77): turns with speaker, time
// and paragraphs of inline pieces. Notion and Confluence each turn these into
// their own format. Work notes (#72) never get this far (pure, unit-tested).

import { withoutNotes } from "../../document/annotate";
import { unescapeName } from "../../names/turns";
import { markOf } from "../../transcribe/marks";
import { HEAD, STAMP_ONLY } from "../cues";

export type Inline =
  | { kind: "text"; text: string }
  /** `==word==`: a word whisper was unsure about (#11). */
  | { kind: "uncertain"; text: string }
  /** A transcription mark (#71), with its brackets: `[lacht]`. */
  | { kind: "mark"; text: string }
  /** `[Pause 6 s]` */
  | { kind: "pause"; text: string };

export type Paragraph = Inline[];

export interface Turn {
  speaker: string | null;
  /** `hh:mm:ss` */
  time: string;
  paragraphs: Paragraph[];
}

export interface Parts {
  /** Text before the first turn head, if any. */
  intro: Paragraph[];
  turns: Turn[];
}

const PAUSE = /^[Pp]ause [^\]]+$/;
// Escaped characters are hidden behind private-use characters while the line
// is split, so `\[Firma\]` and `\=\=` stay text.
const HIDE = 0xe000;
const ESCAPED = /\\([\\*_[\]#>`=~<-])/g;
const TOKEN = /==([^=\n]+?)==|\[([^\]\n]+)\]/g;

const hide = (line: string) => line.replace(ESCAPED, (_, c: string) => String.fromCharCode(HIDE + c.charCodeAt(0)));
const show = (text: string) => text.replace(/[\ue000-\ue0ff]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HIDE));

/** Bold and italic markers out: the target tools get plain words. */
const plain = (text: string) =>
  show(text.replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=$|[^\w*])/g, "$1$2"));

/** One paragraph of Markdown as inline pieces; neighbouring text joins. */
export function inlines(markdown: string): Paragraph {
  const line = hide(markdown.replace(/\s+/g, " ").trim());
  const out: Paragraph = [];
  const push = (piece: Inline) => {
    if (piece.text === "") return;
    const last = out[out.length - 1];
    if (last && last.kind === piece.kind && piece.kind === "text") last.text += piece.text;
    else out.push(piece);
  };
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const index = m.index ?? 0;
    push({ kind: "text", text: plain(line.slice(at, index)) });
    if (m[1] !== undefined) push({ kind: "uncertain", text: plain(m[1]) });
    else {
      const inner = show(m[2]);
      if (PAUSE.test(inner)) push({ kind: "pause", text: `[${inner}]` });
      else if (markOf(inner)) push({ kind: "mark", text: `[${inner}]` });
      else push({ kind: "text", text: `[${plain(m[2])}]` });
    }
    at = index + m[0].length;
  }
  push({ kind: "text", text: plain(line.slice(at)) });
  return out;
}

/** The turns of a Markdown body (without front matter). */
export function transcriptParts(body: string): Parts {
  const intro: Paragraph[] = [];
  const turns: Turn[] = [];
  let lines: string[] = [];
  const target = () => (turns.length > 0 ? turns[turns.length - 1].paragraphs : intro);
  const flush = () => {
    const text = lines.join(" ").trim();
    if (text !== "") target().push(inlines(text));
    lines = [];
  };
  for (const raw of withoutNotes(body).split(/\r?\n/)) {
    const head = HEAD.exec(raw);
    const stamp = head ? null : STAMP_ONLY.exec(raw);
    if (head || stamp) {
      flush();
      turns.push({ speaker: head ? unescapeName(head[1]) : null, time: head ? head[2] : stamp![1], paragraphs: [] });
    } else if (raw.trim() === "") {
      flush();
    } else {
      lines.push(raw);
    }
  }
  flush();
  return { intro, turns };
}

const length = (p: Paragraph) => p.reduce((n, x) => n + x.text.length, 0);

/** Where to cut text of at most `max` characters: after a sentence, else after a word. */
function cutAt(text: string, max: number): number {
  const head = text.slice(0, max);
  const sentence = Math.max(...[". ", "? ", "! ", "… "].map((end) => head.lastIndexOf(end)));
  if (sentence > max / 3) return sentence + 2;
  const word = head.lastIndexOf(" ");
  return word > 0 ? word + 1 : max;
}

/**
 * Paragraphs of at most `max` characters, cut after sentences (Notion takes
 * 2000 characters per piece of text). Shorter paragraphs stay as they are.
 */
export function splitLong(paragraph: Paragraph, max: number): Paragraph[] {
  if (length(paragraph) <= max) return [paragraph];
  const out: Paragraph[] = [];
  let current: Paragraph = [];
  let size = 0;
  const queue = paragraph.map((x) => ({ ...x }));
  while (queue.length > 0) {
    const piece = queue.shift()!;
    if (size + piece.text.length <= max) {
      current.push(piece);
      size += piece.text.length;
      continue;
    }
    if (piece.kind === "text" && max - size > 0) {
      const cut = cutAt(piece.text, max - size);
      const before = piece.text.slice(0, cut).trimEnd();
      if (before !== "") current.push({ kind: "text", text: before });
      queue.unshift({ kind: "text", text: piece.text.slice(cut).trimStart() });
    } else if (current.length === 0) {
      // A single piece longer than max (an uncertain stretch): cut it as it is.
      current.push({ ...piece, text: piece.text.slice(0, max) });
      queue.unshift({ ...piece, text: piece.text.slice(max) });
    } else {
      queue.unshift(piece);
    }
    out.push(current);
    current = [];
    size = 0;
  }
  if (current.length > 0) out.push(current);
  return out.filter((p) => length(p) > 0);
}
