// Reviewing uncertain words in the formatted text (#58): where the marks
// `==word==` are, the place being looked at as a decoration, and the two
// decisions (keep the word, correct it), each one transaction and so one
// undo step.

import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { parseTimestamp } from "$lib/format";
import { estimateTime, type ReviewSpan } from "$lib/review/review";

/** Uncertain places of the document, neighbouring marks joined, with an estimated time. */
export function docSpans(doc: Node, duration: number | null): ReviewSpan[] {
  const uncertain = doc.type.schema.marks.uncertain;
  if (!uncertain) return [];
  const stamps: { pos: number; time: number }[] = [];
  const spans: ReviewSpan[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "timestamp") {
      const time = parseTimestamp(String(node.attrs.value));
      if (time !== null) stamps.push({ pos, time });
      return false;
    }
    if (!node.isText) return true;
    if (!uncertain.isInSet(node.marks)) return false;
    const last = spans.at(-1);
    if (last && last.to === pos) {
      last.to = pos + node.nodeSize;
      last.text += node.text ?? "";
    } else {
      spans.push({ from: pos, to: pos + node.nodeSize, text: node.text ?? "", time: null });
    }
    return false;
  });
  if (stamps.length === 0) return spans;
  const end = doc.content.size;
  for (const span of spans) {
    let i = -1;
    while (i + 1 < stamps.length && stamps[i + 1].pos < span.from) i++;
    if (i < 0) continue;
    const next = stamps[i + 1];
    const ratio = (span.from - stamps[i].pos) / Math.max(1, (next ? next.pos : end) - stamps[i].pos);
    span.time = estimateTime(stamps[i].time, next ? next.time : duration, ratio);
  }
  return spans;
}

/** The mark is gone, the word stays. */
export function acceptSpan(state: EditorState, span: { from: number; to: number }): Transaction | null {
  const uncertain = state.schema.marks.uncertain;
  if (!uncertain) return null;
  const tr = state.tr.removeMark(span.from, span.to, uncertain);
  return tr.docChanged ? tr : null;
}

/** The words of the place become `text`, without the mark; other marks stay. */
export function replaceSpan(state: EditorState, span: { from: number; to: number }, text: string): Transaction | null {
  const uncertain = state.schema.marks.uncertain;
  const first = state.doc.nodeAt(span.from);
  const marks = (first?.marks ?? []).filter((m) => m.type !== uncertain);
  const tr = text
    ? state.tr.replaceWith(span.from, span.to, state.schema.text(text, marks))
    : state.tr.delete(span.from, span.to);
  return tr.docChanged ? tr : null;
}

/** Turns the document into `next`, replacing only what differs: one step. */
export function replaceDocTr(state: EditorState, next: Node): Transaction | null {
  const old = state.doc;
  const start = old.content.findDiffStart(next.content);
  if (start === null) return null;
  const end = old.content.findDiffEnd(next.content);
  if (!end) return null;
  let { a: endA, b: endB } = end;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  return state.tr.replace(start, endA, next.slice(start, endB));
}

const key = new PluginKey<DecorationSet>("review");

/** Sets (or clears, with null) the place shown as current. */
export function setCurrent(tr: Transaction, span: { from: number; to: number } | null): Transaction {
  return tr.setMeta(key, span ?? "clear");
}

/** Shows the current place of the review as `.uncertain--current`. */
export function reviewPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const meta = tr.getMeta(key) as { from: number; to: number } | "clear" | undefined;
        if (meta === "clear") return DecorationSet.empty;
        if (meta) {
          return DecorationSet.create(tr.doc, [
            Decoration.inline(meta.from, meta.to, { class: "uncertain--current" }),
          ]);
        }
        return set.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations: (state) => key.getState(state),
    },
  });
}
