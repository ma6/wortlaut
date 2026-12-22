<script lang="ts">
  // The transcript text in Milkdown, without a toolbar: formatting by
  // shortcuts and markdown input rules. Keeps the loaded markdown wherever
  // it can (preserveSource), so unchanged blocks are written back as they were.
  import { onDestroy, onMount } from "svelte";
  import { Editor, defaultValueCtx, documentSerializerCtx, editorViewCtx, markdownSourceKey, parserCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
  import { commonmark } from "@milkdown/kit/preset/commonmark";
  import { history } from "@milkdown/kit/plugin/history";
  import { closeHistory } from "@milkdown/kit/prose/history";
  import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
  import { getMarkdown, replaceAll as replaceAllMarkdown } from "@milkdown/kit/utils";
  import { Plugin, Selection, TextSelection } from "@milkdown/kit/prose/state";
  import type { EditorView } from "@milkdown/kit/prose/view";
  import { parseTimestamp } from "$lib/format";
  import { configureTranscript, transcriptSyntax } from "$lib/document/editor/syntax";
  import { renameSpeakerInDoc } from "$lib/document/editor/rename";
  import { asAssignment, speakerPlugin } from "$lib/document/editor/speakers";
  import { docPosition, markdownRange, type MarkdownRange } from "$lib/document/editor/assign";
  import { assignTo, speakersBetween, type Assignment, type Problem, type Target } from "$lib/document/assign";
  import {
    acceptSpan as acceptTr,
    docSpans,
    replaceDocTr,
    replaceSpan as replaceTr,
    reviewPlugin,
    setCurrent,
  } from "$lib/document/editor/review";
  import type { ReviewSpan } from "$lib/review/review";
  import { $prose as prose } from "@milkdown/kit/utils";
  import { settings } from "$lib/settings.svelte";
  import { notePlace, noteText, spaced } from "$lib/document/annotate";
  import {
    clearFind as clearFindTr,
    currentSelection,
    findPlugin,
    replaceAllTr,
    replaceCurrentTr,
    resultOf,
    setQuery,
    stepTr,
  } from "$lib/document/editor/find";
  import { playingPlugin, playingTurn, setPlaying, turnFor } from "$lib/document/editor/playing";
  import { NO_RESULT, type FindOptions, type FindResult, type ReplaceResult } from "$lib/document/find";

  interface Props {
    /** The markdown body (without front matter) to start with. */
    markdown: string;
    /** Language of the text, for spell checking and screen readers. */
    lang?: string;
    label: string;
    /** Called after every change made in the editor, with the new body. */
    onchange: (markdown: string) => void;
    /** A name was changed in a turn head (#47). */
    onrename?: (from: string, to: string) => void;
    /** A timestamp was clicked (#25), in seconds. */
    onplay?: (seconds: number) => void;
    /** A work note was double-clicked (#72): its index among all notes. */
    onnote?: (index: number) => void;
    /** Right click on a name in a turn head (#93). */
    onspeakermenu?: (at: { x: number; y: number }) => void;
  }

  let { markdown, lang, label, onchange, onrename, onplay, onnote, onspeakermenu }: Props = $props();

  /** Double-clicking a work note opens it for editing (#72). */
  const editNoteOnDoubleClick = new Plugin({
    props: {
      handleDoubleClickOn(view, _pos, node, nodePos) {
        if (node.type.name !== "comment") return false;
        let index = -1;
        view.state.doc.descendants((n, p) => {
          if (n.type.name === "comment" && p <= nodePos) index++;
          return true;
        });
        if (index >= 0) onnote?.(index);
        return true;
      },
    },
  });

  /** Clicking a timestamp plays the recording from there (#25). */
  const playOnClick = new Plugin({
    props: {
      handleClickOn(_view, _pos, node) {
        if (node.type.name !== "timestamp") return false;
        const seconds = parseTimestamp(String(node.attrs.value));
        if (seconds !== null) onplay?.(seconds);
        return false;
      },
    },
  });

  let root: HTMLDivElement;
  let editor: Editor | null = null;
  /** True while the text is replaced from outside: that is no edit. */
  let replacing = false;

  onMount(() => {
    void Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root);
        ctx.set(defaultValueCtx, markdown);
        ctx.set(preserveSourceCtx, true);
        configureTranscript(ctx);
        ctx.get(listenerCtx).markdownUpdated((_ctx, next, prev) => {
          if (!replacing && next !== prev) onchange(next);
        });
      })
      .use(commonmark)
      .use(history)
      .use(listener)
      .use(transcriptSyntax)
      .use(
        prose(() =>
          speakerPlugin({
            replacing: () => replacing,
            onrename: (a, b) => onrename?.(a, b),
            onmenu: (at) => onspeakermenu?.(at),
          }),
        ),
      )
      .use(prose(() => playOnClick))
      .use(prose(() => editNoteOnDoubleClick))
      .use(prose(() => reviewPlugin()))
      .use(prose(() => findPlugin()))
      .use(prose(() => playingPlugin()))
      .create()
      .then((created) => {
        editor = created;
        created.action((ctx) => {
          const dom = ctx.get(editorViewCtx).dom;
          dom.setAttribute("aria-label", label);
          dom.setAttribute("aria-multiline", "true");
          dom.setAttribute("role", "textbox");
          if (lang) dom.setAttribute("lang", lang);
        });
        if (pendingFind) find(...pendingFind);
        pendingFind = null;
      });
  });

  onDestroy(() => {
    void editor?.destroy();
    editor = null;
  });

  /** The current body as markdown. */
  export function current(): string | null {
    return editor?.action(getMarkdown()) ?? null;
  }

  /** Replaces the text (e.g. after a change on disk), keeping the cursor if it can. */
  export function replace(next: string): void {
    if (!editor) return;
    replacing = true;
    try {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { anchor } = view.state.selection;
        replaceAllMarkdown(next)(ctx);
        const size = view.state.doc.content.size;
        const pos = Math.min(anchor, size);
        view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(pos))).setMeta("addToHistory", false));
      });
    } finally {
      replacing = false;
    }
  }

  /** The last timestamp up to the end of the cursor's paragraph (#25). */
  export function timestampAtCursor(): number | null {
    let found: number | null = null;
    editor?.action((ctx) => {
      const { state } = ctx.get(editorViewCtx);
      const head = state.selection.$head;
      const end = head.depth > 0 ? head.end(1) : head.pos;
      state.doc.nodesBetween(0, end, (node) => {
        if (node.type.name === "timestamp") found = parseTimestamp(String(node.attrs.value)) ?? found;
        return true;
      });
    });
    return found;
  }

  /**
   * The turns the selection touches, as indices (#60). A turn starts with
   * its timestamp; everything up to the end of a paragraph belongs to the
   * turn whose timestamp came last.
   */
  export function selectedTurns(): [number, number] | null {
    return (
      editor?.action((ctx) => {
        const { state } = ctx.get(editorViewCtx);
        const turnAt = (pos: number) => {
          const resolved = state.doc.resolve(pos);
          const end = resolved.depth > 0 ? resolved.end(1) : pos;
          let count = 0;
          state.doc.nodesBetween(0, end, (node) => {
            if (node.type.name === "timestamp") count++;
            return true;
          });
          return count - 1;
        };
        const { from, to } = state.selection;
        const last = turnAt(to);
        return last < 0 ? null : ([Math.max(0, turnAt(from)), last] as [number, number]);
      }) ?? null
    );
  }

  /** Uncertain places for the review (#58). */
  export function reviewSpans(duration: number | null): ReviewSpan[] {
    return editor?.action((ctx) => docSpans(ctx.get(editorViewCtx).state.doc, duration)) ?? [];
  }

  /** Marks the place as current, selects it and scrolls it into the middle. */
  export function showSpan(span: ReviewSpan | null): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let tr = setCurrent(view.state.tr, span).setMeta("addToHistory", false);
      if (span) tr = tr.setSelection(TextSelection.create(tr.doc, span.from, span.to));
      view.dispatch(tr);
      if (!span) return;
      const { node } = view.domAtPos(span.from + 1);
      const el = node instanceof Element ? node : node.parentElement;
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      el?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    });
  }

  export function acceptSpan(span: ReviewSpan): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = acceptTr(view.state, span);
      if (tr) view.dispatch(tr);
    });
  }

  export function replaceSpan(span: ReviewSpan, text: string): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = replaceTr(view.state, span, text);
      if (tr) view.dispatch(tr);
    });
  }

  /**
   * Sets a changed body as an edit (#59): only the blocks that differ are
   * replaced, as one undo step, and the change is reported like typing.
   */
  export function replaceBody(next: string): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const doc = ctx.get(parserCtx)(next);
      const tr = doc ? replaceDocTr(view.state, doc) : null;
      if (tr) view.dispatch(tr);
    });
  }

  /** The text as Markdown with the selection as offsets (#93). */
  function selectedRange(): MarkdownRange | null {
    return (
      editor?.action((ctx) => {
        const { state } = ctx.get(editorViewCtx);
        const serialize = ctx.get(documentSerializerCtx);
        return markdownRange(state, (doc) => serialize(doc, markdownSourceKey.getState(state)));
      }) ?? null
    );
  }

  /** The selection as offsets in the Markdown body (#99, #103). */
  export function selection(): MarkdownRange | null {
    return selectedRange();
  }

  /** The people whose turns the selection touches (#93). */
  export function selectedSpeakers(): string[] | null {
    const range = selectedRange();
    return range && speakersBetween(range.body, range.from, range.to);
  }

  /** Gives the turn at the cursor, or the selected text, to someone else (#93, #94), as one undo step. */
  export function assign(target: Target, duration: number | null): Assignment | Problem {
    const range = selectedRange();
    const result = range ? assignTo(range.body, range.from, range.to, target, duration) : "noTurn";
    if (typeof result === "string") return result;
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const parse = ctx.get(parserCtx);
      const doc = parse(result.body);
      const tr = doc ? replaceDocTr(view.state, doc) : null;
      if (!tr) return;
      const caret = docPosition(result.body, result.caret, parse);
      if (caret !== null) {
        tr.setSelection(Selection.near(tr.doc.resolve(Math.min(caret, tr.doc.content.size)))).scrollIntoView();
      }
      view.dispatch(closeHistory(asAssignment(tr)));
    });
    return result;
  }

  /** Puts a mark like `[lacht]` at the cursor, as one unit (#71). */
  export function insertMark(label: string): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const { from, to } = state.selection;
      const leaf = "\uFFFC";
      const before = state.doc.textBetween(Math.max(0, from - 1), from, "\n", leaf);
      const after = state.doc.textBetween(to, Math.min(state.doc.content.size, to + 1), "\n", leaf);
      const around = spaced(before, after, "x");
      const node = state.schema.nodes.note.create({ value: label });
      const nodes = [
        ...(around.startsWith(" ") ? [state.schema.text(" ")] : []),
        node,
        ...(around.endsWith(" ") ? [state.schema.text(" ")] : []),
      ];
      const tr = state.tr.replaceWith(from, to, nodes);
      const end = from + nodes.reduce((n, x) => n + x.nodeSize, 0);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
      view.focus();
    });
  }

  /** Work notes (#72), in text order. */
  export function noteSpans(): ReviewSpan[] {
    const spans: ReviewSpan[] = [];
    editor?.action((ctx) => {
      ctx.get(editorViewCtx).state.doc.descendants((node, pos) => {
        if (node.type.name === "comment") {
          spans.push({ from: pos, to: pos + node.nodeSize, text: String(node.attrs.value), time: null });
        }
        return true;
      });
    });
    return spans;
  }

  /**
   * Adds a work note at the cursor (#72): never into a turn head and never
   * at the start of a line (see `notePlace`).
   */
  export function insertNote(text: string): void {
    const value = noteText(text);
    if (!value) return;
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const cursor = state.selection.$head;
      if (!cursor.parent.isTextblock) return;
      const start = cursor.start();
      const leaf = (node: { type: { name: string } }) => (node.type.name === "hardbreak" ? "\n" : "\uFFFC");
      const block = state.doc.textBetween(start, cursor.end(), "", leaf);
      let hasStamp = false;
      cursor.parent.forEach((child) => {
        if (child.type.name === "timestamp") hasStamp = true;
      });
      const at = start + notePlace(block, cursor.pos - start, (line, index) => hasStamp && index === 0);
      const before = state.doc.textBetween(Math.max(start, at - 1), at, "", leaf);
      const after = state.doc.textBetween(at, Math.min(cursor.end(), at + 1), "", leaf);
      const around = spaced(before, after, "x");
      const nodes = [
        ...(around.startsWith(" ") ? [state.schema.text(" ")] : []),
        state.schema.nodes.comment.create({ value }),
        ...(around.endsWith(" ") ? [state.schema.text(" ")] : []),
      ];
      const tr = state.tr.insert(at, nodes);
      const end = at + nodes.reduce((n, x) => n + x.nodeSize, 0);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
      view.focus();
    });
  }

  /** Changes a work note, or removes it with `null`, as one undo step. */
  export function setNote(span: ReviewSpan, text: string | null): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      if (state.doc.nodeAt(span.from)?.type.name !== "comment") return;
      const value = text === null ? "" : noteText(text);
      if (value) {
        view.dispatch(state.tr.setNodeMarkup(span.from, undefined, { value }));
        return;
      }
      // The space before the note goes with it.
      const from = state.doc.textBetween(Math.max(0, span.from - 1), span.from) === " " ? span.from - 1 : span.from;
      view.dispatch(state.tr.delete(from, span.to));
    });
  }

  /**
   * A right click outside the selection puts the cursor there, as in other
   * Mac apps (#110); inside, the selection stays.
   */
  export function placeCaret(x: number, y: number): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const pos = view.posAtCoords({ left: x, top: y })?.pos;
      const { from, to } = view.state.selection;
      if (pos === undefined || (from !== to && pos >= from && pos <= to)) return;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).setMeta("addToHistory", false));
    });
  }

  /** Where the cursor is on screen, for a menu next to it. */
  export function caretPoint(): { x: number; y: number } | null {
    return (
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const box = view.coordsAtPos(view.state.selection.head);
        return { x: box.left, y: box.bottom + 4 };
      }) ?? null
    );
  }

  /** Scrolls a position into the middle of the text column. */
  function scrollTo(view: EditorView, pos: number): void {
    const { node } = view.domAtPos(pos + 1);
    const el = node instanceof Element ? node : node.parentElement;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  }

  /** A search asked for before the editor was ready (switching the view). */
  let pendingFind: [string, FindOptions] | null = null;

  /** Selects the current match and scrolls to it; focus stays in the find bar. */
  function showMatch(view: EditorView): FindResult {
    const selection = currentSelection(view.state);
    if (selection) {
      view.dispatch(view.state.tr.setSelection(selection).setMeta("addToHistory", false));
      scrollTo(view, selection.from);
    }
    return resultOf(view.state);
  }

  /** Find (#96): starts or changes the search from the cursor. */
  export function find(query: string, options: FindOptions): FindResult {
    if (!editor) pendingFind = [query, options];
    return (
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(setQuery(view.state.tr, query, options, view.state.selection.from));
        return showMatch(view);
      }) ?? NO_RESULT
    );
  }

  export function findStep(direction: 1 | -1): FindResult {
    return (
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(stepTr(view.state, direction));
        return showMatch(view);
      }) ?? NO_RESULT
    );
  }

  /** Replaces the current match, unless it is a name in a head, and goes on. */
  export function replaceCurrent(text: string): ReplaceResult {
    return (
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const tr = replaceCurrentTr(view.state, text);
        if (!tr) return { ...resultOf(view.state), replaced: 0 };
        view.dispatch(tr);
        return { ...showMatch(view), replaced: 1 };
      }) ?? { ...NO_RESULT, replaced: 0 }
    );
  }

  /** Replaces every match outside the heads, as one undo step. */
  export function replaceAll(text: string): ReplaceResult {
    return (
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const all = replaceAllTr(view.state, text);
        if (!all) return { ...resultOf(view.state), replaced: 0 };
        view.dispatch(all.tr);
        return { ...resultOf(view.state), replaced: all.replaced };
      }) ?? { ...NO_RESULT, replaced: 0 }
    );
  }

  export function clearFind(): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(clearFindTr(view.state.tr));
    });
  }

  /**
   * Marks the turn playing at `seconds` (#98), or none with null. With
   * `follow`, a new turn is scrolled into view.
   */
  export function highlightTime(seconds: number | null, follow: boolean): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const before = playingTurn(view.state);
      const next = turnFor(view.state.doc, seconds);
      if (before?.from === next?.from && before?.to === next?.to) return;
      view.dispatch(setPlaying(view.state.tr, seconds));
      if (!next || !follow) return;
      const dom = view.nodeDOM(next.from);
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (dom instanceof Element) dom.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
    });
  }

  /** Puts the cursor back into the text. */
  export function focus(): void {
    editor?.action((ctx) => ctx.get(editorViewCtx).focus());
  }

  /** Renames a person in every turn head, as one undo step. */
  export function rename(from: string, to: string): void {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = renameSpeakerInDoc(view.state, from, to);
      if (tr) view.dispatch(tr);
    });
  }
</script>

<div
  class="editor selectable"
  class:editor--playable={onplay !== undefined}
  style:--transcript-font="var(--font-transcript-{settings.transcriptFont})"
  bind:this={root}
></div>

<style>
  .editor :global(.ProseMirror) {
    max-width: var(--measure);
    min-height: 12rem;
    outline: none;
    white-space: pre-wrap;
    line-height: var(--line-height-reading);
    font-family: var(--transcript-font, var(--font-ui));
  }

  .editor :global(.ProseMirror p) {
    margin: 0 0 var(--space-4);
  }

  /* A click plays the recording from there (#25). */
  .editor--playable :global(.timestamp) {
    cursor: pointer;
  }

  .editor :global(.timestamp),
  .editor :global(.pause) {
    font-family: var(--font-mono);
    font-size: 0.9em;
    color: var(--text-secondary);
  }

  .editor :global(.note) {
    color: var(--text-secondary);
  }

  /* Work notes (#72): a small label in the text, not part of what was said. */
  .editor :global(.comment) {
    display: inline-block;
    max-width: 18em;
    overflow: hidden;
    padding: 0 0.4em;
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-sm);
    background: var(--surface-sunken);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--font-size-sm);
    line-height: var(--line-height-tight);
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: baseline;
    cursor: default;
  }

  /* Transcription marks (#71): one unit, quieter than the words. */
  .editor :global(.note--mark) {
    padding: 0 0.15em;
    border-radius: var(--radius-sm);
    background: var(--surface-sunken);
    font-style: italic;
  }

  /* People in the turn heads (#47); accent while the name is being edited. */
  .editor :global(.speaker) {
    padding: 0 0.3em;
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-sm);
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }

  .editor :global(.speaker--active) {
    border-color: var(--accent-ink);
  }

  .editor :global(.ProseMirror-selectednode) {
    outline: var(--border-width) solid var(--accent-ink);
    border-radius: var(--radius-sm);
  }

  .editor :global(mark.uncertain) {
    color: inherit;
    background: color-mix(in srgb, var(--status-warning, var(--accent)) 22%, transparent);
    border-radius: 2px;
  }

  /* The turn playing (#98): a tint and a line at the side, not only a colour. */
  .editor :global(.turn--playing) {
    background: var(--turn-playing);
    box-shadow: -6px 0 0 var(--turn-playing-edge);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }

  /* Find (#96): the current match also gets a frame, not only a colour. */
  .editor :global(.find-match) {
    background: var(--find-match);
    border-radius: 2px;
  }

  .editor :global(.find-match--current) {
    background: var(--find-match-current);
    outline: 2px solid var(--accent-ink);
    outline-offset: 1px;
  }

  /* The place being reviewed (#58): a frame as well, not only a colour. */
  .editor :global(.uncertain--current) {
    outline: 2px solid var(--accent-ink);
    outline-offset: 1px;
    border-radius: 2px;
  }
</style>
