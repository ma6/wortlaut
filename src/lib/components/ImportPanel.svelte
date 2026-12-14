<script lang="ts">
  import { onMount } from "svelte";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent, formatTimestamp } from "$lib/format";
  import { AUTO, importer } from "$lib/import/importer.svelte";
  import { languageOptions } from "$lib/languages";
  import { suggestedLanguage } from "$lib/transcribe/text";
  import { errorMessage, fileName, formatList, languageName, trackLabel } from "$lib/import/text";
  import { modelStore } from "$lib/models/store.svelte";
  import { entryName } from "$lib/models/models";
  import { settings } from "$lib/settings.svelte";

  let dragging = $state(false);
  let selectedTrack = $state(0);

  const phase = $derived(importer.phase);
  const busy = $derived(phase.name === "probing" || phase.name === "converting" || phase.name === "transcribing");
  const model = $derived(settings.whisperModel);
  const modelReady = $derived(modelStore.isInstalled(model));

  // Ticks once a second while transcribing, for the elapsed time.
  let now = $state(Date.now());
  $effect(() => {
    if (phase.name !== "transcribing") return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  onMount(() => {
    if (!isTauri()) return;
    const cleanups: Promise<() => void>[] = [
      importer.init(),
      modelStore.init(),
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

  function openSettings() {
    void invoke("open_settings", { title: t("settings.title") });
  }

  function startTranscription() {
    void importer.transcribe(model);
  }

  // The chosen language stays selectable even if it was just removed in Settings.
  const languageChoices = $derived(
    languageOptions(
      importer.language === AUTO || settings.inputLanguages.includes(importer.language)
        ? settings.inputLanguages
        : [...settings.inputLanguages, importer.language],
      i18n.locale,
    ),
  );
  const detected = $derived(importer.detection.state === "detected" ? importer.detection.detection : null);
  const suggestion = $derived(detected ? suggestedLanguage(detected, settings.inputLanguages) : null);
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
      {#if phase.error}
        <div class="notice notice--error" role="alert">
          <h1 id="import-title" class="notice__title">{t("transcribe.error.title")}</h1>
          <p>{phase.error}</p>
        </div>
      {:else}
        <h1 id="import-title">{t("import.ready.title")}</h1>
        <p class="text-secondary">{t("import.ready.text")}</p>
      {/if}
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
        <dt>{t("transcribe.model")}</dt>
        <dd>{entryName(model, i18n.locale)}</dd>
      </dl>
      <div class="field language">
        <label class="field__label" for="input-language">{t("transcribe.language.label")}</label>
        <select id="input-language" bind:value={importer.language} aria-describedby="input-language-hint">
          <option value={AUTO}>{t("transcribe.language.auto")}</option>
          {#each languageChoices as language (language.code)}
            <option value={language.code}>{language.name}</option>
          {/each}
        </select>
        <p id="input-language-hint" class="field__hint" aria-live="polite">
          {#if importer.detection.state === "detecting"}
            {t("transcribe.language.detecting")}
          {:else if detected?.language}
            {t("transcribe.language.detected", { name: languageName(detected.language, i18n.locale) })}
          {:else}
            {t("transcribe.language.later")}
          {/if}
        </p>
        {#if suggestion}
          {@const name = languageName(suggestion, i18n.locale)}
          <div class="suggestion">
            <p>{t("transcribe.language.suggestion", { name })}</p>
            <button class="button" type="button" onclick={() => importer.addAndUseLanguage(suggestion)}>
              {t("transcribe.language.add", { name })}
            </button>
          </div>
        {/if}
      </div>
      {#if !modelReady}
        <p class="text-secondary">{t("transcribe.needsModel", { name: entryName(model, i18n.locale) })}</p>
      {/if}
      <div class="actions">
        <button class="button" type="button" onclick={chooseFile}>{t("import.chooseAnother")}</button>
        {#if modelReady}
          <button class="button button--primary" type="button" onclick={startTranscription}>
            {t("transcribe.start")}
          </button>
        {:else}
          <button class="button button--primary" type="button" onclick={openSettings}>
            {t("transcribe.openSettings")}
          </button>
        {/if}
      </div>
    </div>
  {:else if phase.name === "transcribing"}
    <div class="center">
      <h1 id="import-title" class="mono selectable">{fileName(phase.path)}</h1>
      <p>
        {phase.ratio === 0
          ? t("transcribe.preparing")
          : t("transcribe.running", { percent: formatPercent(phase.ratio, i18n.locale) })}
      </p>
      <progress
        aria-label={t("transcribe.progressLabel")}
        max="1"
        value={phase.ratio === 0 ? undefined : phase.ratio}
      ></progress>
      <p class="text-secondary hint mono">
        {t("transcribe.elapsed", { time: formatTimestamp((now - phase.startedAt) / 1000) })}
      </p>
      <button class="button" type="button" onclick={() => importer.cancelTranscription()}>
        {t("transcribe.cancel")}
      </button>
    </div>
  {:else if phase.name === "transcribed"}
    <div class="result">
      <header class="result__header">
        <div>
          <h1 id="import-title">{t("transcribe.done.title")}</h1>
          <p class="text-secondary">{t("transcribe.done.text")}</p>
        </div>
        <button class="button" type="button" onclick={chooseFile}>{t("import.chooseAnother")}</button>
      </header>
      <dl class="facts">
        <dt>{t("import.ready.file")}</dt>
        <dd class="mono selectable">{fileName(phase.path)}</dd>
        {#if phase.transcript.language}
          <dt>{t("transcribe.done.language")}</dt>
          <dd>{languageName(phase.transcript.language, i18n.locale)}</dd>
        {/if}
        <dt>{t("transcribe.done.duration")}</dt>
        <dd class="mono">{formatTimestamp(phase.transcript.durationSeconds)}</dd>
        <dt>{t("transcribe.model")}</dt>
        <dd>{entryName(phase.transcript.model, i18n.locale)}</dd>
        <dt>{t("transcribe.done.took")}</dt>
        <dd class="mono">{formatTimestamp(phase.elapsedSeconds)}</dd>
      </dl>
      <h2 class="visually-hidden">{t("transcribe.done.segments")}</h2>
      {#if phase.transcript.segments.length === 0}
        <p class="text-secondary">{t("transcribe.done.empty")}</p>
      {:else}
        <ol class="segments selectable" lang={phase.transcript.language ?? undefined}>
          {#each phase.transcript.segments as segment, i (i)}
            <li>
              <span class="mono text-secondary">{formatTimestamp(segment.start)}</span>
              <span>{segment.text}</span>
            </li>
          {/each}
        </ol>
      {/if}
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

  .language {
    width: min(24rem, 80vw);
    text-align: left;
  }

  .language select {
    width: 100%;
  }

  .suggestion {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
    margin-top: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  }

  .result {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-6);
    overflow-y: auto;
    min-height: 0;
  }

  .result__header {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .result .facts {
    justify-self: start;
  }

  .segments {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    max-width: 72ch;
  }

  .segments li {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-3);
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
