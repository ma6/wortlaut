<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent, formatTimestamp } from "$lib/format";
  import { importer } from "$lib/import/importer.svelte";
  import { errorMessage, fileName, formatList, trackLabel } from "$lib/import/text";

  let dragging = $state(false);
  let selectedTrack = $state(0);

  const phase = $derived(importer.phase);
  const busy = $derived(phase.name === "probing" || phase.name === "converting");

  onMount(() => {
    if (!isTauri()) return;
    const cleanups: Promise<() => void>[] = [
      importer.init(),
      getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") dragging = !busy;
        else if (p.type === "leave") dragging = false;
        else if (p.type === "drop") {
          dragging = false;
          if (!busy) void importer.open(p.paths);
        }
      }),
    ];
    return () => cleanups.forEach((c) => void c.then((stop) => stop()));
  });

  async function chooseFile() {
    const path = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: t("import.filterName"), extensions: importer.extensions }],
    });
    if (typeof path === "string") await importer.open([path]);
  }

  $effect(() => {
    if (phase.name === "chooseTrack") selectedTrack = 0;
  });
</script>

<section class="import" aria-labelledby="import-title" aria-busy={busy}>
  {#if phase.name === "idle" || phase.name === "error"}
    <div class="center">
      {#if phase.name === "error"}
        <div class="notice notice--error" role="alert">
          <h1 id="import-title" class="notice__title">{t("import.error.title")}</h1>
          {#if phase.path}<p class="mono selectable">{fileName(phase.path)}</p>{/if}
          <p>{errorMessage(phase.error, importer.extensions, i18n.locale)}</p>
        </div>
      {:else}
        <h1 id="import-title">{t("main.empty.title")}</h1>
        <p class="text-secondary">{t("main.empty.text")}</p>
      {/if}
      <button class="button button--primary" type="button" onclick={chooseFile}>{t("import.choose")}</button>
      <p class="text-secondary hint">{t("import.dropHint")}</p>
      <p class="text-secondary hint">
        {t("import.formats", { formats: formatList(importer.extensions, i18n.locale) })}
      </p>
    </div>
  {:else if phase.name === "probing"}
    <div class="center">
      <h1 id="import-title" class="visually-hidden">{fileName(phase.path)}</h1>
      <p class="mono selectable">{fileName(phase.path)}</p>
      <p>{t("import.probing")}</p>
      <progress aria-label={t("import.probing")}></progress>
    </div>
  {:else if phase.name === "chooseTrack"}
    <form
      class="center"
      onsubmit={(e) => {
        e.preventDefault();
        void importer.chooseTrack(selectedTrack);
      }}
    >
      <h1 id="import-title" class="mono selectable">{fileName(phase.path)}</h1>
      <fieldset class="field tracks" aria-describedby="track-hint">
        <legend class="field__label">{t("import.chooseTrack.legend")}</legend>
        <p id="track-hint" class="field__hint">
          {t("import.chooseTrack.hint", { count: phase.probe.audioTracks.length })}
        </p>
        {#each phase.probe.audioTracks as track (track.index)}
          <label class="track">
            <input type="radio" name="track" value={track.index} bind:group={selectedTrack} />
            {trackLabel(track, i18n.locale)}
          </label>
        {/each}
      </fieldset>
      <div class="actions">
        <button class="button" type="button" onclick={() => importer.reset()}>{t("import.chooseAnother")}</button>
        <button class="button button--primary" type="submit">{t("import.chooseTrack.use")}</button>
      </div>
    </form>
  {:else if phase.name === "converting"}
    <div class="center">
      <h1 id="import-title" class="mono selectable">{fileName(phase.path)}</h1>
      <p>
        {phase.ratio === null
          ? t("import.converting")
          : t("import.convertingPercent", { percent: formatPercent(phase.ratio, i18n.locale) })}
      </p>
      <progress
        aria-label={t("import.progressLabel")}
        max="1"
        value={phase.ratio ?? undefined}
      ></progress>
      <button class="button" type="button" onclick={() => importer.cancel()}>{t("import.cancel")}</button>
    </div>
  {:else if phase.name === "ready"}
    <div class="center">
      <h1 id="import-title">{t("import.ready.title")}</h1>
      <p class="text-secondary">{t("import.ready.text")}</p>
      <dl class="facts">
        <dt>{t("import.ready.file")}</dt>
        <dd class="mono selectable">{fileName(phase.path)}</dd>
        {#if phase.audio.durationSeconds !== null}
          <dt>{t("import.ready.duration")}</dt>
          <dd class="mono">{formatTimestamp(phase.audio.durationSeconds)}</dd>
        {/if}
        {#if phase.probe.audioTracks.length > 1}
          <dt>{t("import.chooseTrack.legend")}</dt>
          <dd>{trackLabel(phase.probe.audioTracks[phase.source.track], i18n.locale)}</dd>
        {/if}
      </dl>
      <button class="button" type="button" onclick={chooseFile}>{t("import.chooseAnother")}</button>
    </div>
  {/if}

  {#if dragging}
    <div class="drop" aria-hidden="true">{t("import.dropOverlay")}</div>
  {/if}
</section>

<style>
  .import {
    position: relative;
    flex: 1;
    display: grid;
    min-height: 0;
  }

  .center {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }

  .center p {
    max-width: 48ch;
  }

  .hint {
    font-size: var(--font-size-sm);
  }

  progress {
    width: min(24rem, 80vw);
    accent-color: var(--accent);
  }

  .notice {
    display: grid;
    gap: var(--space-2);
    max-width: 48ch;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
    text-align: left;
  }

  .notice__title {
    font-size: var(--font-size-md);
    color: var(--status-error);
  }

  .tracks {
    border: 0;
    padding: 0;
    text-align: left;
    min-width: min(28rem, 80vw);
  }

  .track {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0;
  }

  .actions {
    display: flex;
    gap: var(--space-2);
  }

  :global([data-platform="windows"]) .actions {
    flex-direction: row-reverse;
  }

  .facts {
    display: grid;
    grid-template-columns: auto auto;
    gap: var(--space-1) var(--space-4);
    text-align: left;
  }

  .facts dt {
    color: var(--text-secondary);
  }

  .drop {
    position: absolute;
    inset: var(--space-3);
    display: grid;
    place-items: center;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    color: var(--accent);
    border: 2px dashed var(--accent);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--surface) 85%, transparent);
    pointer-events: none;
  }
</style>
