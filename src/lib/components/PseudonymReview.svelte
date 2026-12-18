<script lang="ts">
  // Review before saving a pseudonymised copy (#12): every finding can be
  // taken or left out; the transcript itself keeps its names.
  import { onDestroy, onMount } from "svelte";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatFileSize, formatNumber, formatPercent } from "$lib/format";
  import { fileName } from "$lib/import/text";
  import { modelStore } from "$lib/models/store.svelte";
  import { detectPlatform } from "$lib/platform";
  import type { Term } from "$lib/pseudonym/pseudonym";
  import type { Review } from "$lib/pseudonym/review.svelte";

  interface Props {
    review: Review;
    onclose: () => void;
    /** The copy is written (#81): the page opens it in the editor. */
    onsaved: (path: string) => void;
  }

  let { review, onclose, onsaved }: Props = $props();

  async function save(): Promise<void> {
    const path = await review.save();
    if (path) onsaved(path);
  }

  let newTerm = $state("");
  let newPlaceholder = $state("");

  const namesEntry = $derived(modelStore.entries.find((e) => e.key === "names"));
  const shown = $derived(
    review.terms.filter((term) => term.source === "own" || review.occurrencesOf(term).length > 0),
  );
  const platform = detectPlatform();
  const revealLabel = $derived(
    t(`export.reveal.${platform === "windows" || platform === "macos" ? platform : "other"}`),
  );

  // Once the model is downloaded here, search right away.
  let wasInstalled: boolean | null = null;
  $effect(() => {
    const installed = namesEntry?.status.state === "installed";
    if (installed && wasInstalled === false) void review.start();
    wasInstalled = installed;
  });

  onMount(() => void review.start());
  onDestroy(() => review.dispose());

  function groupState(term: Term): "all" | "none" | "some" {
    const list = review.occurrencesOf(term);
    const taken = list.filter((o) => review.isTaken(o)).length;
    return taken === list.length ? "all" : taken === 0 ? "none" : "some";
  }

  function addTerm(event: SubmitEvent) {
    event.preventDefault();
    review.addTerm(newTerm, newPlaceholder);
    newTerm = "";
    newPlaceholder = "";
  }
</script>

<article class="review" aria-labelledby="review-title">
  <header class="review__header">
    <div>
      <h1 id="review-title">{t("pseudonym.title.heading")}</h1>
      <p class="text-secondary">{t("pseudonym.intro", { name: fileName(review.session.path) })}</p>
    </div>
    <button class="button" type="button" onclick={onclose}>{t("pseudonym.back")}</button>
  </header>

  <div class="notice" role="note">
    <p><strong>{t("pseudonym.incomplete.title")}</strong> {t("pseudonym.incomplete.text")}</p>
  </div>

  <section class="model" aria-live="polite">
    {#if review.model.state === "running"}
      <p>{t("pseudonym.model.runningPercent", { percent: formatPercent(review.model.ratio, i18n.locale) })}</p>
      <progress max="1" value={review.model.ratio || undefined} aria-label={t("pseudonym.model.running")}></progress>
    {:else if review.model.state === "done"}
      <p class="text-secondary">{t("pseudonym.model.done", { count: review.model.count })}</p>
    {:else if review.model.state === "failed"}
      <p role="alert">{t("pseudonym.model.failed")}</p>
    {:else if namesEntry}
      <p class="text-secondary">{t("pseudonym.model.offer")}</p>
      {#if namesEntry.status.state === "downloading"}
        {@const got = namesEntry.status.receivedBytes}
        <progress max={namesEntry.sizeBytes} value={got} aria-label={t("pseudonym.model.downloading")}></progress>
        <button class="button" type="button" onclick={() => modelStore.cancel(namesEntry)}>
          {t("models.action.cancel")}
        </button>
      {:else}
        <button class="button" type="button" onclick={() => modelStore.download(namesEntry)}>
          {t("pseudonym.model.download", { size: formatFileSize(namesEntry.sizeBytes, i18n.locale) })}
        </button>
      {/if}
      {#if modelStore.errors.names}
        <p role="alert">{modelStore.errors.names}</p>
      {/if}
    {/if}
  </section>

  <section aria-labelledby="findings-title" class="findings">
    <h2 id="findings-title">{t("pseudonym.findings")}</h2>
    {#if shown.length === 0}
      <p class="text-secondary">{t("pseudonym.none")}</p>
    {:else}
      <ul class="terms">
        {#each shown as term (term.id)}
          {@const list = review.occurrencesOf(term)}
          {@const state = groupState(term)}
          <li class="term">
            <div class="term__row">
              <label class="term__take">
                <input
                  type="checkbox"
                  checked={state === "all"}
                  indeterminate={state === "some"}
                  disabled={list.length === 0}
                  onchange={(e) => review.toggleTerm(term, e.currentTarget.checked)}
                />
                <span class="term__label selectable">{term.label}</span>
              </label>
              <span aria-hidden="true">→</span>
              <input
                class="term__placeholder"
                type="text"
                autocomplete="off"
                spellcheck="false"
                aria-label={t("pseudonym.placeholderFor", { name: term.label })}
                value={term.placeholder}
                readonly={term.source === "speaker"}
                onchange={(e) => review.setPlaceholder(term, e.currentTarget.value)}
              />
              <span class="text-secondary small">
                {t(`pseudonym.source.${term.source}`)} ·
                {list.length === 0 ? t("pseudonym.noPlace") : t("pseudonym.places", { count: formatNumber(list.length, i18n.locale) })}
              </span>
              {#if term.source === "own"}
                <button class="button" type="button" onclick={() => review.removeTerm(term)}>
                  {t("pseudonym.remove")}
                </button>
              {/if}
            </div>
            {#if list.length > 0}
              <details>
                <summary class="small">{t("pseudonym.showPlaces")}</summary>
                <ul class="places">
                  {#each list as o (o.id)}
                    <li>
                      <label>
                        <input type="checkbox" checked={review.isTaken(o)} onchange={(e) => review.toggle(o, e.currentTarget.checked)} />
                        <span class="selectable">…{o.before}<mark>{o.match}</mark>{o.after}…</span>
                      </label>
                    </li>
                  {/each}
                </ul>
              </details>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <form class="add" onsubmit={addTerm} aria-labelledby="add-title">
    <h2 id="add-title">{t("pseudonym.add.title")}</h2>
    <p class="text-secondary small">{t("pseudonym.add.hint")}</p>
    <div class="add__row">
      <input type="text" autocomplete="off" spellcheck="false" aria-label={t("pseudonym.add.term")} placeholder={t("pseudonym.add.term")} bind:value={newTerm} />
      <input type="text" autocomplete="off" spellcheck="false" aria-label={t("pseudonym.add.placeholder")} placeholder={t("pseudonym.add.placeholderExample")} bind:value={newPlaceholder} />
      <button class="button" type="submit" disabled={!newTerm.trim() || !newPlaceholder.trim()}>{t("pseudonym.add.button")}</button>
    </div>
  </form>

  {#if review.error}
    <div class="notice notice--error" role="alert"><p>{review.error}</p></div>
  {/if}

  <footer class="actions">
    <button class="button button--primary" type="button" disabled={review.saving} onclick={() => void save()}>
      {t("pseudonym.save", { count: formatNumber(review.takenCount, i18n.locale) })}
    </button>
    {#if review.savedPath}
      {@const saved = review.savedPath}
      <p role="status">{t("pseudonym.saved", { name: fileName(saved) })}</p>
      <button class="button" type="button" onclick={() => revealItemInDir(saved)}>{revealLabel}</button>
    {/if}
  </footer>
</article>

<style>
  .review {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    padding: var(--space-6);
    max-width: calc(var(--measure) + 2 * var(--space-6));
  }

  .review__header {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .notice {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 8%, var(--surface));
  }

  .notice--error {
    border-color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
  }

  .model,
  .findings,
  .add {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }

  .model progress {
    width: min(24rem, 100%);
  }

  .terms {
    display: grid;
    gap: var(--space-2);
    width: 100%;
    padding: 0;
    list-style: none;
  }

  .term {
    display: grid;
    gap: var(--space-1);
    padding-bottom: var(--space-2);
    border-bottom: var(--border-width) solid var(--separator);
  }

  .term__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .term__take {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 12rem;
  }

  .term__label {
    font-weight: var(--font-weight-semibold);
  }

  .term__placeholder {
    width: 11rem;
  }

  .places {
    display: grid;
    gap: var(--space-1);
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
  }

  .places label {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
  }

  mark {
    color: inherit;
    background: color-mix(in srgb, var(--accent) 22%, transparent);
    border-radius: 2px;
  }

  .add__row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
</style>
