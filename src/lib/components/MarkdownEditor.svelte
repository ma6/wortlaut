<script lang="ts">
  // The transcript text in Milkdown, without a toolbar: formatting by
  // shortcuts and markdown input rules. Keeps the loaded markdown wherever
  // it can (preserveSource), so unchanged blocks are written back as they were.
  import { onDestroy, onMount } from "svelte";
  import { Editor, defaultValueCtx, editorViewCtx, parserCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
  import { commonmark } from "@milkdown/kit/preset/commonmark";
  import { history } from "@milkdown/kit/plugin/history";
  import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
  import { getMarkdown, replaceAll } from "@milkdown/kit/utils";
  import { Plugin, Selection, TextSelection } from "@milkdown/kit/prose/state";
  import { parseTimestamp } from "$lib/format";
  import { configureTranscript, transcriptSyntax } from "$lib/document/editor/syntax";
  import { renameSpeakerInDoc } from "$lib/document/editor/rename";
  import { speakerPlugin } from "$lib/document/editor/speakers";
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
  import { spaced } from "$lib/document/annotate";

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
  }

  let { markdown, lang, label, onchange, onrename, onplay }: Props = $props();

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
      .use(prose(() => speakerPlugin({ replacing: () => replacing, onrename: (a, b) => onrename?.(a, b) })))
      .use(prose(() => playOnClick))
      .use(prose(() => reviewPlugin()))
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
        replaceAll(next)(ctx);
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

  /* The place being reviewed (#58): a frame as well, not only a colour. */
  .editor :global(.uncertain--current) {
    outline: 2px solid var(--accent-ink);
    outline-offset: 1px;
    border-radius: 2px;
  }
</style>
