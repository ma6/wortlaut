// Subtitles and plain text from a transcript (#15). Everything is built from
// the Markdown body, the same for a fresh transcript and an edited .md:
// turns start at their timestamps, end at the next one (or at the exact end
// of the turn, when the transcription is still at hand). Within a turn the
// time is spread over sentences by their length.

import { parseTimestamp } from "../format";
import { unescapeName } from "../names/turns";

export interface TurnBlock {
  start: number;
  speaker: string | null;
  /** Plain text, without Markdown and without pauses. */
  text: string;
}

export interface Cue {
  start: number;
  end: number;
  /** Set on the first cue of a turn only. */
  speaker: string | null;
  text: string;
}

/** Characters per subtitle line; two lines at most. */
export const LINE_CHARS = 42;

export const HEAD = /^\*\*(.+?)\*\* \[(\d{2}:\d{2}:\d{2})\][ \t]*$/;
export const STAMP_ONLY = /^\[(\d{2}:\d{2}:\d{2})\][ \t]*$/;

/** Markdown of a turn as plain text. */
export function plainText(markdown: string): string {
  return markdown
    // Work notes are for reviewing, not for readers (#72).
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\[[Pp]ause [^\]\n]+\]/g, " ")
    .replace(/==([^=\n]+)==/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\\*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/\\([\\*_[\]#>`-])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The turns of a Markdown body: `**Name** [hh:mm:ss]` or `[hh:mm:ss]` lines. */
export function turnBlocks(body: string): TurnBlock[] {
  const blocks: TurnBlock[] = [];
  let lines: string[] = [];
  const flush = () => {
    const last = blocks[blocks.length - 1];
    if (last) last.text = plainText(lines.join("\n"));
    lines = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const head = HEAD.exec(raw);
    const stamp = head ? null : STAMP_ONLY.exec(raw);
    if (head || stamp) {
      flush();
      const time = parseTimestamp(head ? head[2] : stamp![1]) ?? 0;
      blocks.push({ start: time, speaker: head ? unescapeName(head[1]) : null, text: "" });
    } else if (blocks.length > 0) {
      lines.push(raw);
    }
  }
  flush();
  return blocks.filter((b) => b.text !== "");
}

/**
 * Sentences, then pieces of at most `max` characters (at commas, then words).
 * The first piece may be shorter, to leave room for the speaker's name.
 */
export function pieces(text: string, max = 2 * LINE_CHARS, firstMax = max): string[] {
  const out: string[] = [];
  const limit = () => (out.length === 0 ? firstMax : max);
  for (const sentence of text.split(/(?<=[.?!…])\s+/)) {
    if (sentence.length <= limit()) {
      out.push(sentence);
      continue;
    }
    let current = "";
    const parts = sentence.split(/(?<=,)\s+/).flatMap((part) => (part.length <= max ? [part] : part.split(/\s+/)));
    for (const part of parts) {
      const next = current ? `${current} ${part}` : part;
      if (next.length > limit() && current) {
        out.push(current);
        current = part;
      } else {
        current = next;
      }
    }
    if (current) out.push(current);
  }
  return out.filter((p) => p !== "");
}

/**
 * Cues for all turns. A turn ends at `ends[i]` when given (exact times from
 * the transcription), else where the next one starts, the last at `duration`.
 */
export function cues(blocks: readonly TurnBlock[], duration: number | null, ends?: readonly number[]): Cue[] {
  const out: Cue[] = [];
  /** Cues never overlap: timestamps have whole seconds, two turns can share one. */
  let floor = 0;
  blocks.forEach((block, i) => {
    const start = Math.max(block.start, floor);
    const next = blocks[i + 1]?.start;
    let end = ends && ends.length === blocks.length ? ends[i] : (next ?? duration ?? start + estimate(block.text));
    if (next !== undefined) end = Math.min(end, next);
    if (end <= start) end = start + estimate(block.text);
    // SRT puts "Name: " in front of the first line.
    const parts = pieces(block.text, 2 * LINE_CHARS, 2 * LINE_CHARS - (block.speaker ? block.speaker.length + 2 : 0));
    const total = parts.reduce((sum, p) => sum + p.length, 0) || 1;
    let at = start;
    parts.forEach((text, k) => {
      const length = ((end - start) * text.length) / total;
      const cueEnd = k === parts.length - 1 ? end : at + length;
      out.push({ start: at, end: cueEnd, speaker: k === 0 ? block.speaker : null, text });
      at = cueEnd;
    });
    floor = end;
  });
  return out;
}

/** About 15 characters per second, for a turn without a known end. */
function estimate(text: string): number {
  return Math.max(1, text.length / 15);
}

/** A cue text in at most two lines of about LINE_CHARS. */
export function wrap(text: string): string[] {
  if (text.length <= LINE_CHARS) return [text];
  // Break at the space closest to the middle, so both lines are similar.
  const middle = text.length / 2;
  let best = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === " " && (best === -1 || Math.abs(i - middle) < Math.abs(best - middle))) best = i;
  }
  return best === -1 ? [text] : [text.slice(0, best), text.slice(best + 1)];
}
