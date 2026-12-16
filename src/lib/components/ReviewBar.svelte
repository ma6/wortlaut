<script lang="ts">
  // Reviewing uncertain words (#58), above the playback bar. The app shows
  // one place after the other; here you decide: keep, correct or skip.
  // The menu "Edit" has the same actions with shortcuts.
  import { tick } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { detectPlatform } from "$lib/platform";
  import { setSetting, settings } from "$lib/settings.svelte";
  import type { Review } from "$lib/review/review.svelte";

  interface Props {
    review: Review;
    /** Listening needs the recording; a pseudonymised version has none. */
    playable: boolean;
    onlisten: () => void;
  }

  let { review, playable, onlisten }: Props = $props();

  let correcting = $state(false);
  let value = $state("");
  let input: HTMLInputElement | undefined = $state();

  const mac = detectPlatform() === "macos";
  const tip = (label: string, key: string) => `${label} (${mac ? key : key.replace("⇧", "Shift+").replace("⌥", "Alt+").replace("⌘", "Ctrl+")})`;

  const left = $derived(review.spans.length);
  const skipped = $derived(review.index === null ? review.spans.length : 0);

  // A new place ends a correction that was started.
  $effect(() => {
    void review.current;
    correcting = false;
  });

  /** Opens the field with the words of the place, ready to type over. */
  export async function startCorrecting(): Promise<void> {
    if (!review.current) return;
    value = review.current.text;
    correcting = true;
    await tick();
    input?.select();
  }

  function replace(): void {
    if (!value.trim()) return;
    correcting = false;
    review.correct(value);
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      correcting = false;
    } else if (event.key === "Enter") {
      event.preventDefault();
      replace();
    }
  }
</script>

<div class="bar review" role="group" aria-label={t("review.label")}>
  {#if review.current}
    <p class="where">
      <span class="text-secondary">{t("review.word")}</span>
      <strong class="word selectable">{review.current.text}</strong>
      <span class="text-secondary small">{t("review.left", { left, total: review.total })}</span>
    </p>

    {#if correcting}
      <form
        class="correct"
        onsubmit={(e) => {
          e.preventDefault();
          replace();
        }}
      >
        <label class="visually-hidden" for="review-correct">{t("review.correctLabel")}</label>
        <input
          id="review-correct"
          bind:this={input}
          bind:value
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder={t("review.correctLabel")}
          {onkeydown}
        />
        <button class="button button--primary" type="submit" disabled={!value.trim()}>{t("review.replace")}</button>
        <button class="button" type="button" onclick={() => (correcting = false)}>{t("review.cancel")}</button>
      </form>
    {:else}
      <div class="actions">
        <button
          class="button"
          type="button"
          disabled={!playable || review.current.time === null}
          title={playable ? tip(t("review.listen"), "⌥⌘L") : t("review.noPlayback")}
          onclick={onlisten}>{t("review.listen")}</button
        >
        <button class="button button--primary" type="button" title={tip(t("review.keep"), "⌘↩")} onclick={() => review.accept()}
          >{t("review.keep")}</button
        >
        <button class="button" type="button" onclick={() => void startCorrecting()}>{t("review.correct")}</button>
        <button class="button" type="button" onclick={() => review.skip()}>{t("review.skip")}</button>
        <span class="steps">
          <button
            class="button step"
            type="button"
            aria-label={t("review.previous")}
            title={tip(t("review.previous"), "⇧⌘G")}
            onclick={() => review.previous()}>‹</button
          >
          <button
            class="button step"
            type="button"
            aria-label={t("review.next")}
            title={tip(t("review.next"), "⌘G")}
            onclick={() => review.next()}>›</button
          >
        </span>
      </div>
    {/if}
  {:else}
    <p class="where" role="status">
      {skipped > 0 ? t("review.end", { count: skipped }) : t("review.done")}
    </p>
    {#if skipped > 0}
      <button class="button" type="button" onclick={() => review.show(0)}>{t("review.restart")}</button>
    {/if}
  {/if}

  <span class="end">
    {#if playable}
      <label class="auto small">
        <input
          type="checkbox"
          checked={settings.reviewAutoPlay}
          onchange={(e) => void setSetting("reviewAutoPlay", e.currentTarget.checked)}
        />
        {t("review.autoPlay")}
      </label>
    {/if}
    <button
      class="close"
      type="button"
      aria-label={t("review.close")}
      title={tip(t("review.close"), "⇧⌘U")}
      onclick={() => review.stop()}>×</button
    >
  </span>
</div>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-2) var(--space-5);
    border-top: var(--border-width) solid var(--separator);
    background: color-mix(in srgb, var(--accent) 6%, var(--surface-sunken));
  }

  .where {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
  }

  .word {
    max-width: 16rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .actions,
  .correct,
  .steps,
  .end {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .correct input {
    width: 14rem;
  }

  .step {
    min-width: 2rem;
  }

  .end {
    margin-left: auto;
  }

  .auto {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-secondary);
  }

  .close {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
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
