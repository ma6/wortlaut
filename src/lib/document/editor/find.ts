// Find and replace in the formatted text (#96). Matches are searched in the
// text of each paragraph, across marks; timestamps, pauses, marks and notes
// are atoms and never part of a match. Names in turn heads are found but
// not replaced. Replacing is one transaction, so ⌘Z takes it back at once.

import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { findIn, matchFrom, overlaps, step, type FindOptions, type FindResult, type Match } from "../find";
import { speakerHeads } from "./speakers";

/** Matches in the document, in document positions. */
export function docMatches(doc: Node, query: string, options: FindOptions): Match[] {
  if (query === "") return [];
  const heads = speakerHeads(doc);
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const at: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i++) at.push(start + i);
        text += child.text;
      } else {
        at.push(start);
        text += "\uFFFC";
      }
    });
    for (const r of findIn(text, query, options)) {
      const range = { from: at[r.from], to: at[r.to - 1] + 1 };
      out.push({ ...range, locked: heads.some((h) => overlaps(h, range)) });
    }
    return false;
  });
  return out;
}

interface State {
  query: string;
  options: FindOptions;
  matches: Match[];
  index: number | null;
}

const EMPTY: State = { query: "", options: { caseSensitive: false }, matches: [], index: null };
const key = new PluginKey<State>("find");

type Meta = { query: string; options: FindOptions; near: number } | { index: number | null } | "clear";

export function findState(state: EditorState): State {
  return key.getState(state) ?? EMPTY;
}

export function resultOf(state: EditorState): FindResult {
  const { matches, index } = findState(state);
  return { count: matches.length, index };
}

/** Starts or changes the search; the current match is the first from `near`. */
export function setQuery(tr: Transaction, query: string, options: FindOptions, near: number): Transaction {
  return tr.setMeta(key, { query, options, near } satisfies Meta);
}

export function setIndex(tr: Transaction, index: number | null): Transaction {
  return tr.setMeta(key, { index } satisfies Meta);
}

export function clearFind(tr: Transaction): Transaction {
  return tr.setMeta(key, "clear" satisfies Meta);
}

/** The next or previous match becomes current. */
export function stepTr(state: EditorState, direction: 1 | -1): Transaction {
  const { matches, index } = findState(state);
  return setIndex(state.tr, step(index, matches.length, direction));
}

/**
 * Replaces the current match and moves on to the next one. Null if there
 * is nothing to replace or the match is in a turn head.
 */
export function replaceCurrentTr(state: EditorState, text: string): Transaction | null {
  const { matches, index } = findState(state);
  const match = index === null ? undefined : matches[index];
  if (!match || match.locked) return null;
  const tr = state.tr.insertText(text, match.from, match.to);
  return tr.setMeta(NEAR, match.from + text.length);
}

/** Replaces every match outside the turn heads, as one step. */
export function replaceAllTr(state: EditorState, text: string): { tr: Transaction; replaced: number } | null {
  const open = findState(state).matches.filter((m) => !m.locked);
  if (open.length === 0) return null;
  const tr = state.tr;
  for (const m of [...open].reverse()) tr.insertText(text, m.from, m.to);
  return { tr, replaced: open.length };
}

/** Where the current match should be found again after a replacement. */
const NEAR = "find:near";

export function findPlugin(): Plugin<State> {
  return new Plugin<State>({
    key,
    state: {
      init: () => EMPTY,
      apply(tr, value, _old, next) {
        const meta = tr.getMeta(key) as Meta | undefined;
        if (meta === "clear") return EMPTY;
        if (meta && "query" in meta) {
          const matches = docMatches(next.doc, meta.query, meta.options);
          return { query: meta.query, options: meta.options, matches, index: matchFrom(matches, meta.near) };
        }
        if (meta && "index" in meta) return { ...value, index: meta.index };
        if (!tr.docChanged || value.query === "") return value;
        const matches = docMatches(next.doc, value.query, value.options);
        const old = value.index === null ? undefined : value.matches[value.index];
        const near = (tr.getMeta(NEAR) as number | undefined) ?? (old ? tr.mapping.map(old.from) : 0);
        return { ...value, matches, index: matchFrom(matches, near) };
      },
    },
    props: {
      decorations(state) {
        const { matches, index } = findState(state);
        if (matches.length === 0) return DecorationSet.empty;
        return DecorationSet.create(
          state.doc,
          matches.map((m, i) =>
            Decoration.inline(m.from, m.to, { class: i === index ? "find-match find-match--current" : "find-match" }),
          ),
        );
      },
    },
  });
}

/** The selection on the current match, for showing it. */
export function currentSelection(state: EditorState): TextSelection | null {
  const { matches, index } = findState(state);
  const match = index === null ? undefined : matches[index];
  return match ? TextSelection.create(state.doc, match.from, match.to) : null;
}
