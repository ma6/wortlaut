<script lang="ts">
  // Find and replace (#96), between the editor bar and the text. The search
  // runs as you type, in the formatted text and in the source alike; the
  // focus stays here while the text shows and selects the current match.
  // The menu "Edit › Find" has the same actions with shortcuts.
  import { tick, untrack } from "svelte";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { detectPlatform } from "$lib/platform";
  import { NO_RESULT, type FindOptions, type FindResult, type ReplaceResult } from "$lib/document/find";

  /** What the formatted and the source view offer for this. */
  export interface FindTarget {
    find(query: string, options: FindOptions): FindResult;
    findStep(direction: 1 | -1): FindResult;
    replaceCurrent(text: string): ReplaceResult;
    replaceAll(text: string): ReplaceResult;
    clearFind(): void;
    focus(): void;
  }

  let { target, onclose }: { target: FindTarget | undefined; onclose: () => void } = $props();

  let query = $state("");
  let replacement = $state("");
  let caseSensitive = $state(false);
  let replacing = $state(false);
  let result = $state<FindResult>(NO_RESULT);
  let field: HTMLInputElement | undefined = $state();
  let replaceField: HTMLInputElement | undefined = $state();

  const mac = detectPlatform() === "macos";
  const tip = (label: string, key: string) =>
    `${label} (${mac ? key : key.replace("⇧", "Shift+").replace("⌥", "Alt+").replace("⌘", "Ctrl+")})`;

  // Searches again when the words, the option or the view (formatted or source) change.
  $effect(() => {
    const options = { caseSensitive };
    const q = query;
    const into = target;
    untrack(() => {
      result = into ? into.find(q, options) : NO_RESULT;
    });
  });

  const status = $derived(
    query === ""
      ? ""
      : result.count === 0
        ? t("find.none")
        : t("find.count", { index: (result.index ?? 0) + 1, count: result.count }),
  );

  /** Opens the bar, or moves the focus back into it. */
  export async function open(withReplace: boolean): Promise<void> {
    if (withReplace) replacing = true;
    await tick();
    if (withReplace && query !== "") replaceField?.select();
    else field?.select();
  }

  export function next(direction: 1 | -1): void {
    if (!target || query === "") return void field?.focus();
    result = target.findStep(direction);
  }

  function replaceOne(): void {
    if (!target || query === "") return;
    const done = target.replaceCurrent(replacement);
    result = done;
    if (done.replaced === 0 && result.count > 0) announce(t("find.locked"));
  }

  function replaceEvery(): void {
    if (!target || query === "") return;
    const before = result.count;
    const done = target.replaceAll(replacement);
    result = done;
    const kept = before - done.replaced;
    const message = t("find.replaced", { count: done.replaced });
    announce(kept > 0 ? `${message} ${t("find.kept", { count: kept })}` : message);
  }

  function close(): void {
    target?.clearFind();
    onclose();
    target?.focus();
  }

  function onkeydown(event: KeyboardEvent, enter: () => void): void {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      enter();
    }
  }
</script>

<div class="bar find" role="search" aria-label={t("find.label")}>
  <div class="row">
    <label class="visually-hidden" for="find-query">{t("find.field")}</label>
    <input
      id="find-query"
      bind:this={field}
      bind:value={query}
      type="search"
      autocomplete="off"
      spellcheck="false"
      placeholder={t("find.field")}
      onkeydown={(e) => onkeydown(e, () => next(e.shiftKey ? -1 : 1))}
    />
    <p class="status text-secondary" role="status">{status}</p>
    <span class="steps">
      <button
        class="button step"
        type="button"
        disabled={result.count === 0}
        aria-label={t("find.previous")}
        title={tip(t("find.previous"), "⇧⌘G")}
        onclick={() => next(-1)}>‹</button
      >
      <button
        class="button step"
        type="button"
        disabled={result.count === 0}
        aria-label={t("find.next")}
        title={tip(t("find.next"), "⌘G")}
        onclick={() => next(1)}>›</button
      >
    </span>
    <label class="option">
      <input type="checkbox" bind:checked={caseSensitive} />
      {t("find.caseSensitive")}
    </label>
    <button
      class="button toggle"
      class:toggle--on={replacing}
      type="button"
      aria-expanded={replacing}
      aria-controls="find-replace-row"
      title={tip(t("find.showReplace"), "⌥⌘F")}
      onclick={() => {
        replacing = !replacing;
        if (replacing) void tick().then(() => replaceField?.focus());
      }}>{t("find.showReplace")}</button
    >
    <button class="close" type="button" aria-label={t("find.close")} title={t("find.close")} onclick={close}>×</button>
  </div>
  {#if replacing}
    <div class="row" id="find-replace-row">
      <label class="visually-hidden" for="find-replacement">{t("find.replaceField")}</label>
      <input
        id="find-replacement"
        bind:this={replaceField}
        bind:value={replacement}
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder={t("find.replaceField")}
        onkeydown={(e) => onkeydown(e, replaceOne)}
      />
      <button class="button" type="button" disabled={result.count === 0} onclick={replaceOne}>{t("find.replace")}</button>
      <button class="button" type="button" disabled={result.count === 0} onclick={replaceEvery}
        >{t("find.replaceAll")}</button
      >
      <p class="hint text-secondary">{t("find.hint")}</p>
    </div>
  {/if}
</div>

<style>
  .bar {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-5);
    border-bottom: var(--border-width) solid var(--separator);
    background: var(--surface-sunken);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .row input[type="search"],
  .row input[type="text"] {
    width: 16rem;
  }

  .status,
  .hint {
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .status {
    min-width: 6rem;
    font-variant-numeric: tabular-nums;
  }

  .steps {
    display: flex;
    gap: var(--space-1);
  }

  .step {
    min-width: 2rem;
  }

  .option {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--font-size-sm);
    white-space: nowrap;
  }

  .toggle--on {
    background: color-mix(in srgb, var(--accent) 18%, var(--surface-raised));
  }

  .close {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    margin-left: auto;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
  }

  .close:hover {
    color: var(--text);
    background: color-mix(in srgb, var(--text) 10%, transparent);
  }
</style>
