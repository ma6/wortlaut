<script lang="ts">
  // The transcript body as plain Markdown (#42): a text field that grows with
  // its content, so the text column scrolls as in the formatted view. Same
  // props and handle as MarkdownEditor, so the editor can swap the two.
  import { onDestroy, onMount, tick } from "svelte";
  import {
    headLineAt,
    headNameOfLine,
    isEmptiedHeadLine,
    renameSpeakerInMarkdown,
    setHeadName,
  } from "$lib/document/editor/rename";
  import { timestampAtCaret } from "$lib/playback/time";
  import { uncertainSpans, type ReviewSpan } from "$lib/review/review";
  import { assignTo, speakersBetween, type Assignment, type Problem, type Target } from "$lib/document/assign";
  import { turnSpans, turnsBetween } from "$lib/document/retranscribe";
  import { backdropPieces, turnAt } from "$lib/playback/turns";
  import { commentOf, notePlace, notesIn, noteText, spaced } from "$lib/document/annotate";
  import {
    NO_RESULT,
    markdownMatches,
    matchFrom,
    replaceMatches,
    step,
    type FindOptions,
    type FindResult,
    type Match,
    type ReplaceResult,
  } from "$lib/document/find";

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
    text = markdown;
    fit();
    // The width changes with the window, the sidebar and the zoom.
    resize = new ResizeObserver(() => fit());
    resize.observe(area.parentElement ?? area);
  });

  onDestroy(() => {
    resize?.disconnect();
    document.removeEventListener("selectionchange", track);
  });

  /** After assigning (#93), undo changes names that nobody typed. */
  let assigned = false;

  function oninput(event?: Event): void {
    shown = null;
    text = area.value;
    if (found) refind(area.selectionStart);
    if (assigned && event instanceof InputEvent && event.inputType.startsWith("history")) editing = null;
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
    text = next;
    area.setSelectionRange(Math.min(selectionStart, next.length), Math.min(selectionEnd, next.length));
    fit();
  }

  // Review (#58): a textarea cannot colour a word, so a copy of the text
  // lies behind it, invisible except for the marks: the place being
  // reviewed, the matches of a search (#96) and the turn playing (#98).
  let text = $state("");
  let shown: { text: string; span: ReviewSpan } | null = $state(null);
  let backdrop: HTMLDivElement;
  /** The turn being played (#98). */
  let playing: { from: number; to: number } | null = $state(null);

  /** The turns the selection touches, as indices (#60). */
  export function selectedTurns(): [number, number] | null {
    return area ? turnsBetween(turnSpans(area.value), area.selectionStart, area.selectionEnd) : null;
  }

  /** Uncertain places for the review. */
  export function reviewSpans(duration: number | null): ReviewSpan[] {
    return area ? uncertainSpans(area.value, duration) : [];
  }

  /** Marks the place as current, selects its words and scrolls it into the middle. */
  export async function showSpan(span: ReviewSpan | null): Promise<void> {
    if (!area) return;
    shown = span ? { text: area.value, span } : null;
    if (!span) return;
    area.setSelectionRange(span.from + 2, span.to - 2);
    await tick();
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    backdrop?.querySelector("mark.review")?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  }

  /** Replaces a range as typing would, so that undo takes it back. */
  function edit(from: number, to: number, text: string): void {
    const focused = document.activeElement;
    area.focus();
    area.setSelectionRange(from, to);
    const done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
    if (!done) {
      area.setRangeText(text, from, to, "end");
      oninput();
    }
    if (focused instanceof HTMLElement && focused !== area) focused.focus();
  }

  export function acceptSpan(span: ReviewSpan): void {
    if (area) edit(span.from, span.to, span.text);
  }

  export function replaceSpan(span: ReviewSpan, text: string): void {
    if (area) edit(span.from, span.to, text);
  }

  /** Sets a changed body as an edit, only the part that differs (#59). */
  export function replaceBody(next: string): void {
    if (!area || area.value === next) return;
    const old = area.value;
    let start = 0;
    while (start < old.length && start < next.length && old[start] === next[start]) start++;
    let end = 0;
    while (
      end < old.length - start &&
      end < next.length - start &&
      old[old.length - 1 - end] === next[next.length - 1 - end]
    )
      end++;
    edit(start, old.length - end, next.slice(start, next.length - end));
  }

  /** The selection as offsets in the Markdown body (#99, #103). */
  export function selection(): { body: string; from: number; to: number } | null {
    return area ? { body: area.value, from: area.selectionStart, to: area.selectionEnd } : null;
  }

  /** The people whose turns the selection touches (#93). */
  export function selectedSpeakers(): string[] | null {
    return area ? speakersBetween(area.value, area.selectionStart, area.selectionEnd) : null;
  }

  /** Gives the turn at the caret, or the selected text, to someone else (#93, #94). */
  export function assign(target: Target, duration: number | null): Assignment | Problem {
    if (!area) return "noTurn";
    const result = assignTo(area.value, area.selectionStart, area.selectionEnd, target, duration);
    if (typeof result === "string") return result;
    // The name in the head changes, but that renames nobody.
    editing = null;
    assigned = true;
    replaceBody(result.body);
    area.setSelectionRange(result.caret, result.caret);
    return result;
  }

  /** Puts a mark like `[lacht]` at the caret, as typing would (#71). */
  export function insertMark(label: string): void {
    if (!area) return;
    const { selectionStart: from, selectionEnd: to, value } = area;
    edit(from, to, spaced(value.slice(Math.max(0, from - 1), from), value.slice(to, to + 1), `[${label}]`));
  }

  const HEAD = /^(?:\*\*.+?\*\* )?\[\d{2}:\d{2}:\d{2}\][ \t]*$/;

  /** Work notes (#72), in text order. */
  export function noteSpans(): ReviewSpan[] {
    return area ? notesIn(area.value).map((n) => ({ ...n, time: null })) : [];
  }

  /** Adds a work note at the caret, never in a head or at the start of a line (#72). */
  export function insertNote(text: string): void {
    if (!area || !noteText(text)) return;
    const { value } = area;
    const at = notePlace(value, area.selectionEnd, (line) => HEAD.test(line));
    edit(at, at, spaced(value.slice(Math.max(0, at - 1), at), value.slice(at, at + 1), commentOf(text)));
  }

  /** Changes a work note, or removes it with `null`. */
  export function setNote(span: ReviewSpan, text: string | null): void {
    if (!area) return;
    const value = text === null ? "" : noteText(text);
    if (value) return edit(span.from, span.to, commentOf(value));
    const from = area.value[span.from - 1] === " " ? span.from - 1 : span.from;
    edit(from, span.to, "");
  }

  /** Where the caret is on screen, for a menu next to it. */
  export async function caretPoint(): Promise<{ x: number; y: number } | null> {
    if (!area) return null;
    const before = shown;
    const at = area.selectionEnd;
    shown = { text: area.value, span: { from: at, to: at, text: "", time: null } };
    await tick();
    const box = backdrop?.querySelector("mark.review")?.getBoundingClientRect();
    shown = before;
    return box ? { x: box.left, y: box.bottom + 4 } : null;
  }

  // Find (#96): the matches lie in the copy behind the text, like the review.
  let found: { query: string; options: FindOptions; matches: Match[]; index: number | null } | null = $state(null);

  /** Pieces of the copy behind the text, each with the classes of the marks over it. */
  const pieces = $derived.by(() => {
    const ranges: { from: number; to: number; cls: string }[] = [];
    if (shown) ranges.push({ ...shown.span, cls: "review" });
    found?.matches.forEach((m, i) => ranges.push({ ...m, cls: i === found!.index ? "find find--current" : "find" }));
    if (playing) ranges.push({ ...playing, cls: "playing" });
    return backdropPieces(text, ranges);
  });

  function result(): FindResult {
    return found ? { count: found.matches.length, index: found.index } : NO_RESULT;
  }

  /** Searches the text again, the current match the first from `near`. */
  function refind(near: number): void {
    if (!found) return;
    const matches = markdownMatches(area.value, found.query, found.options);
    found = { ...found, matches, index: matchFrom(matches, near) };
  }

  /** Selects the current match and scrolls to it; focus stays in the find bar. */
  async function showMatch(): Promise<void> {
    const match = found?.index != null ? found.matches[found.index] : undefined;
    if (!match) return;
    area.setSelectionRange(match.from, match.to);
    await tick();
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    backdrop?.querySelector("mark.find--current")?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  }

  export function find(query: string, options: FindOptions): FindResult {
    if (!area) return NO_RESULT;
    found = { query, options, matches: [], index: null };
    refind(area.selectionStart);
    void showMatch();
    return result();
  }

  export function findStep(direction: 1 | -1): FindResult {
    if (!found) return NO_RESULT;
    found = { ...found, index: step(found.index, found.matches.length, direction) };
    void showMatch();
    return result();
  }

  /** Replaces the current match, unless it is in a head, a time or a note, and goes on. */
  export function replaceCurrent(text: string): ReplaceResult {
    const match = found?.index != null ? found.matches[found.index] : undefined;
    if (!area || !match || match.locked) return { ...result(), replaced: 0 };
    edit(match.from, match.to, text);
    refind(match.from + text.length);
    void showMatch();
    return { ...result(), replaced: 1 };
  }

  /** Replaces every match that may be replaced, as one undo step. */
  export function replaceAll(text: string): ReplaceResult {
    if (!area || !found) return { ...result(), replaced: 0 };
    const replaced = found.matches.filter((m) => !m.locked).length;
    if (replaced > 0) replaceBody(replaceMatches(area.value, found.matches, text));
    refind(area.selectionStart);
    return { ...result(), replaced };
  }

  export function clearFind(): void {
    found = null;
  }

  /** Puts the caret back into the text. */
  export function focus(): void {
    area?.focus();
  }

  /** A right click in the text field moves the caret by itself (#110). */
  export function placeCaret(_x: number, _y: number): void {}

  /**
   * Marks the turn playing at `seconds` (#98), or none with null. With
   * `follow`, a new turn is scrolled into view.
   */
  export async function highlightTime(seconds: number | null, follow: boolean): Promise<void> {
    if (!area) return;
    const turns = turnSpans(area.value);
    const i = seconds === null ? null : turnAt(turns, seconds);
    const next = i === null ? null : { from: turns[i].headFrom, to: turns[i].textTo };
    if (next?.from === playing?.from && next?.to === playing?.to) return;
    playing = next;
    if (!next || !follow) return;
    await tick();
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    backdrop?.querySelector("mark.playing")?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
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

<div class="wrap">
  <!-- No whitespace inside: the copy must match the text exactly. -->
  <!-- prettier-ignore -->
  <div class="backdrop" aria-hidden="true" bind:this={backdrop}>{#each pieces as piece, i (i)}{#if piece.cls}<mark class={piece.cls}>{piece.text}</mark>{:else}{piece.text}{/if}{/each}</div>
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
</div>

<style>
  .wrap {
    position: relative;
    max-width: var(--measure);
  }

  /* Exactly the text field's box and type, so the mark lands on the word. */
  .backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    color: transparent;
    pointer-events: none;
    font-family: var(--font-mono);
    font-size: 0.9em;
    line-height: var(--line-height-reading);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .backdrop mark {
    color: transparent;
    border-radius: 2px;
  }

  .backdrop .review {
    background: color-mix(in srgb, var(--status-warning, var(--accent)) 22%, transparent);
    outline: 2px solid var(--accent-ink);
    outline-offset: 1px;
  }

  /* The turn playing (#98). */
  .backdrop .playing {
    background: var(--turn-playing);
    box-shadow: -6px 0 0 var(--turn-playing-edge);
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }

  /* Find (#96): the current match also gets a frame, not only a colour. */
  .backdrop .find {
    background: var(--find-match);
  }

  .backdrop .find--current {
    background: var(--find-match-current);
    outline: 2px solid var(--accent-ink);
    outline-offset: 1px;
  }

  .source {
    position: relative;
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
