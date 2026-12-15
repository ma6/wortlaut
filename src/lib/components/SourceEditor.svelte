<script lang="ts">
  // The transcript body as plain Markdown (#42): a text field that grows with
  // its content, so the text column scrolls as in the formatted view. Same
  // props and handle as MarkdownEditor, so the editor can swap the two.
  import { onDestroy, onMount } from "svelte";
  import { renameSpeakerInMarkdown } from "$lib/document/editor/rename";

  interface Props {
    /** The markdown body (without front matter) to start with. */
    markdown: string;
    /** Language of the text, for spell checking and screen readers. */
    lang?: string;
    label: string;
    /** Called after every change made here, with the new body. */
    onchange: (markdown: string) => void;
  }

  let { markdown, lang, label, onchange }: Props = $props();

  let area: HTMLTextAreaElement;
  let resize: ResizeObserver | null = null;

  /** The nearest ancestor that scrolls; growing must not move it. */
  function scroller(): HTMLElement | null {
    for (let el = area.parentElement; el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }

  function fit(): void {
    const box = scroller();
    const top = box?.scrollTop ?? 0;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
    if (box) box.scrollTop = top;
  }

  onMount(() => {
    area.value = markdown;
    fit();
    // The width changes with the window, the sidebar and the zoom.
    resize = new ResizeObserver(() => fit());
    resize.observe(area.parentElement ?? area);
  });

  onDestroy(() => resize?.disconnect());

  function oninput(): void {
    fit();
    onchange(area.value);
  }

  /** The current body as markdown. */
  export function current(): string | null {
    return area ? area.value : null;
  }

  /** Replaces the text (e.g. after a change on disk), keeping the cursor if it can. */
  export function replace(next: string): void {
    if (!area || area.value === next) return;
    const { selectionStart, selectionEnd } = area;
    area.value = next;
    area.setSelectionRange(Math.min(selectionStart, next.length), Math.min(selectionEnd, next.length));
    fit();
  }

  /** Renames a person in every turn head. */
  export function rename(from: string, to: string): void {
    if (!area) return;
    const next = renameSpeakerInMarkdown(area.value, from, to);
    if (next === area.value) return;
    replace(next);
    onchange(next);
  }
</script>

<textarea
  bind:this={area}
  class="source selectable"
  aria-label={label}
  {lang}
  spellcheck="true"
  autocomplete="off"
  autocapitalize="off"
  rows="12"
  {oninput}
></textarea>

<style>
  .source {
    display: block;
    width: 100%;
    max-width: var(--measure);
    min-height: 12rem;
    margin: 0;
    padding: 0;
    resize: none;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 0.9em;
    line-height: var(--line-height-reading);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    outline: none;
  }

  .source:focus-visible {
    outline: var(--focus-width) solid var(--focus-ring);
    outline-offset: var(--space-2);
    border-radius: var(--radius-sm);
  }
</style>
