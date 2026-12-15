<script lang="ts">
  // The transcript body as plain Markdown (#42): a text field that grows with
  // its content, so the text column scrolls as in the formatted view. Same
  // props and handle as MarkdownEditor, so the editor can swap the two.
  import { onDestroy, onMount } from "svelte";
  import {
    headLineAt,
    headNameOfLine,
    isEmptiedHeadLine,
    renameSpeakerInMarkdown,
    setHeadName,
  } from "$lib/document/editor/rename";
  import { timestampAtCaret } from "$lib/playback/time";

  interface Props {
    /** The markdown body (without front matter) to start with. */
    markdown: string;
    /** Language of the text, for spell checking and screen readers. */
    lang?: string;
    label: string;
    /** Called after every change made here, with the new body. */
    onchange: (markdown: string) => void;
    /** A name was changed in a turn head (#47). */
    onrename?: (from: string, to: string) => void;
  }

  let { markdown, lang, label, onchange, onrename }: Props = $props();

  /** The turn head whose name the caret is in, with the name before (#47). */
  let editing: { line: number; original: string } | null = null;

  /** Ends the edit of a head: renames the person, or brings an emptied name back. */
  function endEditing(): void {
    const ended = editing;
    editing = null;
    if (!ended) return;
    const line = area.value.split("\n")[ended.line] ?? "";
    const name = headNameOfLine(line)?.trim();
    if (name && name !== ended.original) {
      onrename?.(ended.original, name);
    } else if (isEmptiedHeadLine(line)) {
      const next = setHeadName(area.value, ended.line, ended.original);
      replace(next);
      onchange(next);
    }
  }

  /** Follows the caret: leaving a head line ends its edit, entering one starts it. */
  function track(): void {
    if (!area || document.activeElement !== area) return;
    const at = headLineAt(area.value, area.selectionStart);
    if (editing && editing.line === at.line) return;
    endEditing();
    if (at.name !== null && area.selectionStart === area.selectionEnd) {
      editing = { line: at.line, original: at.name };
    }
  }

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
    document.addEventListener("selectionchange", track);
    area.value = markdown;
    fit();
    // The width changes with the window, the sidebar and the zoom.
    resize = new ResizeObserver(() => fit());
    resize.observe(area.parentElement ?? area);
  });

  onDestroy(() => {
    resize?.disconnect();
    document.removeEventListener("selectionchange", track);
  });

  function oninput(): void {
    fit();
    onchange(area.value);
    track();
  }

  /** The last timestamp up to the end of the caret's line (#25). */
  export function timestampAtCursor(): number | null {
    return area ? timestampAtCaret(area.value, area.selectionStart) : null;
  }

  /** The current body as markdown. */
  export function current(): string | null {
    return area ? area.value : null;
  }

  /** Replaces the text (e.g. after a change on disk), keeping the cursor if it can. */
  export function replace(next: string): void {
    if (!area || area.value === next) return;
    editing = null;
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
  onkeyup={track}
  onclick={track}
  onblur={endEditing}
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
</style>
