// The turn playing, in the formatted text (#98): its paragraphs get the
// class `turn--playing` as a decoration, so the document and the file stay
// as they are.

import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { parseTimestamp } from "$lib/format";
import { turnAt } from "$lib/playback/turns";

export interface DocTurn {
  time: number;
  /** From the head paragraph up to the next head (or the end). */
  from: number;
  to: number;
}

/**
 * A head paragraph starts with a timestamp, or with a bold name, a space
 * and a timestamp (`**Name** [00:00:03]`).
 */
function headTime(node: Node): number | null {
  if (node.type.name !== "paragraph") return null;
  for (let i = 0; i < Math.min(3, node.childCount); i++) {
    const child = node.child(i);
    if (child.type.name === "timestamp") return parseTimestamp(String(child.attrs.value));
    if (!child.isText) return null;
  }
  return null;
}

/** The turns of the document, top-level blocks only. */
export function docTurns(doc: Node): DocTurn[] {
  const turns: DocTurn[] = [];
  doc.forEach((node, pos) => {
    const time = headTime(node);
    if (time === null) return;
    const last = turns.at(-1);
    if (last) last.to = pos;
    turns.push({ time, from: pos, to: doc.content.size });
  });
  return turns;
}

interface State {
  seconds: number | null;
  turn: { from: number; to: number } | null;
}

const key = new PluginKey<State>("playing");

export function setPlaying(tr: Transaction, seconds: number | null): Transaction {
  return tr.setMeta(key, seconds).setMeta("addToHistory", false);
}

export function playingTurn(state: EditorState): { from: number; to: number } | null {
  return key.getState(state)?.turn ?? null;
}

export function turnFor(doc: Node, seconds: number | null): State["turn"] {
  if (seconds === null) return null;
  const turns = docTurns(doc);
  const i = turnAt(turns, seconds);
  return i === null ? null : { from: turns[i].from, to: turns[i].to };
}

export function playingPlugin(): Plugin<State> {
  return new Plugin<State>({
    key,
    state: {
      init: () => ({ seconds: null, turn: null }),
      apply(tr, value, _old, next) {
        const meta = tr.getMeta(key) as number | null | undefined;
        if (meta !== undefined) return { seconds: meta, turn: turnFor(next.doc, meta) };
        if (!tr.docChanged || value.seconds === null) return value;
        return { ...value, turn: turnFor(next.doc, value.seconds) };
      },
    },
    props: {
      decorations(state) {
        const turn = playingTurn(state);
        if (!turn) return DecorationSet.empty;
        const decorations: Decoration[] = [];
        state.doc.nodesBetween(turn.from, turn.to, (node, pos) => {
          if (pos >= turn.from && node.isBlock) {
            decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "turn--playing" }));
          }
          return false;
        });
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}
