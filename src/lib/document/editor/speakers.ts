// People in the formatted text (#47): the name in every turn head
// `**Name** [hh:mm:ss]` gets a frame, and changing it there renames the
// person once the cursor leaves the name or the editor loses focus. Not on
// every key, or "Anna" would rename everyone to "A" first.

import type { Mark, Node } from "@milkdown/kit/prose/model";
import { isHistoryTransaction } from "@milkdown/kit/prose/history";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";

export interface SpeakerHead {
  /** Start and end of the name. */
  from: number;
  to: number;
  name: string;
  marks: readonly Mark[];
}

/** Turn heads: a paragraph that starts with a bold name, a space and a timestamp. */
export function speakerHeads(doc: Node): SpeakerHead[] {
  const strong = doc.type.schema.marks.strong;
  const heads: SpeakerHead[] = [];
  if (!strong) return heads;
  doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return node.isBlock;
    const first = node.firstChild;
    const second = node.childCount > 1 ? node.child(1) : null;
    if (
      first?.isText &&
      first.text &&
      strong.isInSet(first.marks) &&
      second?.isText &&
      second.text?.startsWith(" ") &&
      node.childCount > 2 &&
      node.child(2).type.name === "timestamp"
    ) {
      heads.push({ from: pos + 1, to: pos + 1 + first.nodeSize, name: first.text, marks: first.marks });
    }
    return false;
  });
  return heads;
}

interface Editing {
  /** Start of the name being edited, mapped through later changes. */
  from: number;
  /** The name before the edit. */
  original: string;
}

interface State {
  heads: SpeakerHead[];
  editing: Editing | null;
  /** An edit that just ended; the view checks it once. */
  ended: Editing | null;
  /** A turn was given to someone else (#93): undo may change names then. */
  assigned: boolean;
}

const key = new PluginKey<State>("speakers");
const BLUR = "speakers:blur";
const ASSIGN = "speakers:assign";

/** Marks a change of names in the heads that renames nobody (#93). */
export function asAssignment(tr: Transaction): Transaction {
  return tr.setMeta(ASSIGN, true);
}

function headAtCursor(heads: SpeakerHead[], state: EditorState): SpeakerHead | null {
  const { empty, head } = state.selection;
  if (!empty) return null;
  return heads.find((h) => head >= h.from && head <= h.to) ?? null;
}

/** A head whose name was emptied: the paragraph starts with " " and a timestamp, or the timestamp. */
function emptiedHeadAt(doc: Node, from: number): boolean {
  if (from < 1 || from > doc.content.size) return false;
  const $pos = doc.resolve(from);
  const para = $pos.parent;
  if (para.type.name !== "paragraph" || $pos.parentOffset !== 0) return false;
  const first = para.firstChild;
  if (first?.type.name === "timestamp") return true;
  return !!(first?.isText && first.text === " " && para.childCount > 1 && para.child(1).type.name === "timestamp");
}

/** The cursor sits where an emptied name was: still editing it. */
function inEmptiedName(state: EditorState, from: number): boolean {
  return state.selection.empty && state.selection.head === from && emptiedHeadAt(state.doc, from);
}

export interface SpeakerOptions {
  /** True while the text is replaced from outside: no edit to follow. */
  replacing: () => boolean;
  onrename: (from: string, to: string) => void;
  /** Right click on a name (#93); the cursor is in it by then. */
  onmenu?: (at: { x: number; y: number }) => void;
}

export function speakerPlugin(options: SpeakerOptions): Plugin<State> {
  let handled: Editing | null = null;
  return new Plugin<State>({
    key,
    state: {
      init: (_, state) => ({ heads: speakerHeads(state.doc), editing: null, ended: null, assigned: false }),
      apply(tr: Transaction, value: State, _old: EditorState, state: EditorState): State {
        const heads = tr.docChanged ? speakerHeads(state.doc) : value.heads;
        const assigned = value.assigned || tr.getMeta(ASSIGN) === true;
        if (options.replacing()) return { heads, editing: null, ended: null, assigned };
        if (tr.getMeta(ASSIGN) || (assigned && isHistoryTransaction(tr))) {
          // The name under the cursor changed, but nobody typed it.
          const at = headAtCursor(heads, state);
          return { heads, editing: at ? { from: at.from, original: at.name } : null, ended: null, assigned };
        }
        const editing = value.editing && { ...value.editing, from: tr.mapping.map(value.editing.from, -1) };
        if (tr.getMeta(BLUR)) return { heads, editing: null, ended: editing, assigned };
        const current = headAtCursor(heads, state);
        if (editing && (current?.from === editing.from || inEmptiedName(state, editing.from))) {
          return { heads, editing, ended: null, assigned };
        }
        // The cursor left the name (or was not in one).
        return {
          heads,
          editing: current ? { from: current.from, original: current.name } : null,
          ended: editing,
          assigned,
        };
      },
    },
    // Typing into an emptied name stays bold, so it remains a head.
    appendTransaction(_trs, _old, state) {
      const editing = key.getState(state)?.editing;
      const strong = state.schema.marks.strong;
      if (!editing || !strong || !inEmptiedName(state, editing.from)) return null;
      if (strong.isInSet(state.storedMarks ?? [])) return null;
      return state.tr.setStoredMarks([strong.create()]);
    },
    props: {
      decorations(state) {
        const value = key.getState(state);
        if (!value) return null;
        const active = value.editing?.from;
        return DecorationSet.create(
          state.doc,
          value.heads.map((h) =>
            Decoration.inline(h.from, h.to, { class: h.from === active ? "speaker speaker--active" : "speaker" }),
          ),
        );
      },
      handleDOMEvents: {
        contextmenu(view, event) {
          if (!options.onmenu) return false;
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          const on = event.target instanceof Element && event.target.closest(".speaker");
          const head = on && pos !== undefined && key.getState(view.state)?.heads.find((h) => pos >= h.from && pos <= h.to);
          if (!head) return false;
          event.preventDefault();
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos!)));
          options.onmenu({ x: event.clientX, y: event.clientY });
          return true;
        },
        blur(view) {
          if (key.getState(view.state)?.editing) view.dispatch(view.state.tr.setMeta(BLUR, true));
          return false;
        },
      },
    },
    view: () => ({
      update(view: EditorView) {
        const ended = key.getState(view.state)?.ended;
        if (!ended || ended === handled) return;
        handled = ended;
        const head = key.getState(view.state)?.heads.find((h) => h.from === ended.from);
        if (head) {
          const name = head.name.trim();
          if (name && name !== ended.original) queueMicrotask(() => options.onrename(ended.original, name));
          return;
        }
        // An emptied name: the old one comes back.
        if (emptiedHeadAt(view.state.doc, ended.from)) {
          queueMicrotask(() => {
            const { state } = view;
            if (!emptiedHeadAt(state.doc, ended.from)) return;
            const strong = state.schema.marks.strong;
            const spaced = state.doc.resolve(ended.from).parent.firstChild?.isText;
            const tr = state.tr.insert(ended.from, state.schema.text(ended.original, [strong.create()]));
            if (!spaced) tr.insert(ended.from + ended.original.length, state.schema.text(" "));
            view.dispatch(tr.setMeta("addToHistory", false));
          });
        }
      },
    }),
  });
}
