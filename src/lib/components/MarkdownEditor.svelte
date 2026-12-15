<script lang="ts">
  // The transcript text in Milkdown, without a toolbar: formatting by
  // shortcuts and markdown input rules. Keeps the loaded markdown wherever
  // it can (preserveSource), so unchanged blocks are written back as they were.
  import { onDestroy, onMount } from "svelte";
  import { Editor, defaultValueCtx, editorViewCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
  import { commonmark } from "@milkdown/kit/preset/commonmark";
  import { history } from "@milkdown/kit/plugin/history";
  import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
  import { getMarkdown, replaceAll } from "@milkdown/kit/utils";
  import { Plugin, Selection } from "@milkdown/kit/prose/state";
  import { parseTimestamp } from "$lib/format";
  import { transcriptSyntax } from "$lib/document/editor/syntax";
  import { renameSpeakerInDoc } from "$lib/document/editor/rename";
  import { speakerPlugin } from "$lib/document/editor/speakers";
  import { $prose as prose } from "@milkdown/kit/utils";
  import { settings } from "$lib/settings.svelte";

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
</style>
