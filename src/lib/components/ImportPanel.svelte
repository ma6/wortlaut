<script lang="ts">
  import { onMount, tick } from "svelte";
  import { TRANSCRIPT_EXTENSIONS } from "$lib/import/transcripts";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatNumber, formatPercent, formatTimestamp } from "$lib/format";
  import { AUTO, importer, recordingName, shortPath } from "$lib/import/importer.svelte";
  import { tool } from "$lib/link/tool.svelte";
  import { looksLikeLink, TOOL_SIZE_BYTES } from "$lib/link/types";
  import { formatFileSize } from "$lib/format";
  import { displayName } from "$lib/export/people";
  import { spokenLanguages } from "$lib/export/markdown";
  import { detectPlatform } from "$lib/platform";
  import PeopleList from "./PeopleList.svelte";
  import InterviewForm from "./InterviewForm.svelte";
  import OptionsForm from "./OptionsForm.svelte";
  import ProfilePicker from "./ProfilePicker.svelte";
  import { WHISPER_MODELS } from "$lib/profiles/profiles";
  import { languageOptions } from "$lib/languages";
  import { suggestedLanguage } from "$lib/transcribe/text";
  import { suggestNames } from "$lib/names/detect";
  import { errorMessage, extensionOf, fileName, formatList, languageName, trackLabel } from "$lib/import/text";
  import { modelStore } from "$lib/models/store.svelte";
  import { entryName } from "$lib/models/models";
  import { settings } from "$lib/settings.svelte";
  import { batch } from "$lib/import/batch.svelte";

  interface Props {
    /** Files dropped on the window: recordings or transcripts. */
    onopen: (paths: string[]) => void;
    /** The transcript was saved for the first time; it opens in the editor. */
    onsaved: (path: string) => void;
    /** A transcript made elsewhere, pasted as text (#18). */
    onpaste: (text: string) => void;
  }

  let { onopen, onsaved, onpaste }: Props = $props();

  // Pasting a transcript from Google Meet, Zoom, Teams … (#18).
  let pasting = $state(false);
  let pasteText = $state("");
  let pasteField: HTMLTextAreaElement | undefined = $state();
  async function startPaste() {
    pasting = true;
    await tick();
    pasteField?.focus();
  }
  function submitPaste(event: SubmitEvent) {
    event.preventDefault();
    if (!pasteText.trim()) return;
    const text = pasteText;
    pasteText = "";
    pasting = false;
    onpaste(text);
  }

  let dragging = $state(false);
  let selectedTrack = $state(0);

  const phase = $derived(importer.phase);
  const busy = $derived(
    phase.name === "downloading" || phase.name === "probing" || phase.name === "converting" || phase.name === "transcribing",
  );

  // A video from a link (#19).
  let linkText = $state("");
  const linkValid = $derived(looksLikeLink(linkText));
  async function openLink(event: SubmitEvent) {
    event.preventDefault();
    if (!linkValid || batch.running || !(await importer.confirmDiscard())) return;
    const url = linkText.trim();
    linkText = "";
    await importer.openLink(url);
  }
  const model = $derived(importer.model);
  const changed = $derived(importer.changed);
  const modelReady = $derived(modelStore.isInstalled(model));
  const speakerModelsReady = $derived(
    modelStore.isInstalled("pyannote-segmentation-3.0") && modelStore.isInstalled("campplus-voxceleb"),
  );
  const speakerCounts = [2, 3, 4, 5, 6];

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
    void importer.applyPreferredProfile();
    const cleanups: Promise<() => void>[] = [
      importer.init(),
      tool.init(),
      getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") dragging = !busy;
        else if (p.type === "leave") dragging = false;
        else if (p.type === "drop") {
          dragging = false;
          const transcript = p.paths.length === 1 && extensionOf(p.paths[0]) === "md";
          if (!busy || transcript) onopen(p.paths);
        }
      }),
    ];
    return () => cleanups.forEach((c) => void c.then((stop) => stop()));
  });

  async function chooseFile() {
    // The page asks before an unsaved transcript is dropped.
    const chosen = await openDialog({
      multiple: true,
      directory: false,
      filters: [
        { name: t("import.filterName"), extensions: importer.extensions },
        { name: t("textImport.filterName"), extensions: [...TRANSCRIPT_EXTENSIONS] },
      ],
    });
    if (chosen && chosen.length > 0) onopen(chosen);
  }

  $effect(() => {
    if (phase.name === "chooseTrack") selectedTrack = 0;
  });

  function openSettings() {
    void invoke("open_settings", { title: t("settings.title"), section: "models" });
  }

  function startTranscription() {
    void importer.transcribe(model, speakerModelsReady);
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
  const platform = detectPlatform();
  const revealLabel = $derived(
    t(`export.reveal.${platform === "windows" || platform === "macos" ? platform : "other"}`),
  );
  const names = $derived(
    phase.name === "transcribed"
      ? new Map(phase.people.map((p) => [p.speaker, displayName(p, i18n.locale)]))
      : new Map<number, string>(),
  );
  /** Language of each person with mixed languages (#27). */
  const personLanguages = $derived(
    phase.name === "transcribed"
      ? new Map(phase.people.flatMap((p) => (p.language ? [[p.speaker, p.language] as const] : [])))
      : new Map<number, string>(),
  );
  const languages = $derived(phase.name === "transcribed" ? spokenLanguages(phase.transcript) : []);

  // Names from the introductions (#34); computed once per transcript.
  const suggestions = $derived(
    phase.name === "transcribed"
      ? suggestNames(
          phase.merged.turns.flatMap((turn) =>
            turn.speaker === null ? [] : [{ speaker: turn.speaker, text: turn.text, start: turn.start }],
          ),
          phase.transcript.language,
        )
      : new Map(),
  );

  const detected = $derived(importer.detection.state === "detected" ? importer.detection.detection : null);
  const suggestion = $derived(detected ? suggestedLanguage(detected, settings.inputLanguages) : null);
</script>

{#snippet mark(fields: string[])}
  {#if fields.some((f) => changed.has(f as never))}<span class="changed-mark">{t("profiles.changed")}</span>{/if}
{/snippet}

<section class="import" aria-labelledby="import-title" aria-busy={busy}>
  {#if phase.name === "idle" || phase.name === "error" || phase.name === "linkError"}
    <div class="center">
      {#if phase.name === "error"}
        <div class="notice notice--error" role="alert">
          <h1 id="import-title" class="notice__title">{t("import.error.title")}</h1>
          {#if phase.path}<p class="mono selectable">{fileName(phase.path)}</p>{/if}
          <p>{errorMessage(phase.error, importer.extensions, i18n.locale)}</p>
        </div>
      {:else if phase.name === "linkError"}
        <div class="notice notice--error" role="alert">
          <h1 id="import-title" class="notice__title">{t("link.error.title")}</h1>
          <p class="mono selectable link-url">{phase.url}</p>
          <p>{t(`link.error.${phase.error.code}`)}</p>
        </div>
      {:else}
        <h1 id="import-title">{t("main.empty.title")}</h1>
        <p class="text-secondary">{t("main.empty.text")}</p>
      {/if}
      <button id="import-start" class="button button--primary" type="button" onclick={chooseFile}>{t("import.choose")}</button>
      <p class="text-secondary hint">{t("import.dropHint")}</p>
      <p class="text-secondary hint">
        {t("import.formats", { formats: formatList(importer.extensions, i18n.locale) })}
      </p>
      <form class="link" onsubmit={openLink}>
        <label class="field__label" for="import-link">{t("link.label")}</label>
        <div class="link__row">
          <input
            id="import-link"
            type="url"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://"
            aria-describedby="import-link-hint"
            bind:value={linkText}
          />
          <button class="button" type="submit" disabled={!linkValid || !tool.installed || tool.installing}>
            {t("link.load")}
          </button>
        </div>
        {#if tool.status && !tool.installed}
          <p id="import-link-hint" class="field__hint">
            {t("link.needsTool", { size: formatFileSize(TOOL_SIZE_BYTES, i18n.locale) })}
          </p>
          <button class="button" type="button" disabled={tool.installing} onclick={() => tool.install()}>
            {tool.installing ? t("link.tool.installing") : t("link.tool.load")}
          </button>
          {#if tool.installing}
            <progress
              max={tool.progress?.totalBytes ?? undefined}
              value={tool.progress?.totalBytes ? tool.progress.receivedBytes : undefined}
              aria-label={t("link.tool.installing")}
            ></progress>
          {/if}
          {#if tool.error}<p class="field__hint link__error" role="alert">{tool.error}</p>{/if}
        {:else}
          <p id="import-link-hint" class="field__hint">{t("link.hint")}</p>
        {/if}
      </form>
      {#if pasting}
        <form class="paste" onsubmit={submitPaste}>
          <label class="field__label" for="import-paste">{t("textImport.pasteLabel")}</label>
          <textarea
            id="import-paste"
            rows="8"
            spellcheck="false"
            aria-describedby="import-paste-hint"
            bind:this={pasteField}
            bind:value={pasteText}
          ></textarea>
          <p id="import-paste-hint" class="field__hint">{t("textImport.pasteHint")}</p>
          <div class="actions">
            <button class="button" type="button" onclick={() => (pasting = false)}>{t("textImport.cancel")}</button>
            <button class="button button--primary" type="submit" disabled={!pasteText.trim()}>
              {t("textImport.take")}
            </button>
          </div>
        </form>
      {:else}
        <button class="button" type="button" onclick={startPaste}>{t("textImport.paste")}</button>
      {/if}
    </div>
  {:else if phase.name === "downloading"}
    <div class="center">
      <h1 id="import-title">{t("link.downloadingTitle")}</h1>
      <p class="mono selectable link-url">{phase.url}</p>
      <p>
        {phase.ratio === null
          ? t("link.downloading")
          : t("link.downloadingPercent", { percent: formatPercent(phase.ratio, i18n.locale) })}
      </p>
      <progress aria-label={t("link.progressLabel")} max="1" value={phase.ratio ?? undefined}></progress>
      <button class="button" type="button" onclick={() => importer.cancelLink()}>{t("link.cancel")}</button>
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
        {#if phase.link}
          <dt>{t("link.video")}</dt>
          <dd class="selectable">{recordingName(phase)}</dd>
          {#if phase.link.channel}
            <dt>{t("link.channel")}</dt>
            <dd class="selectable">{phase.link.channel}</dd>
          {/if}
        {:else}
          <dt>{t("import.ready.file")}</dt>
          <dd class="mono selectable">{fileName(phase.path)}</dd>
        {/if}
        {#if phase.audio.durationSeconds !== null}
          <dt>{t("import.ready.duration")}</dt>
          <dd class="mono">{formatTimestamp(phase.audio.durationSeconds)}</dd>
        {/if}
        {#if phase.probe.audioTracks.length > 1}
          <dt>{t("import.chooseTrack.legend")}</dt>
          <dd>{trackLabel(phase.probe.audioTracks[phase.source.track], i18n.locale)}</dd>
        {/if}
      </dl>
      {#if phase.link}
        <div class="keep-block">
          <label class="keep">
            <input
              type="checkbox"
              checked={importer.keepLinkAudio}
              onchange={(e) => importer.setKeepAudio(e.currentTarget.checked)}
              aria-describedby="keep-audio-ready-hint"
            />
            {t("link.keep")}
          </label>
          <p id="keep-audio-ready-hint" class="field__hint">{t("link.keepHint")}</p>
        </div>
      {/if}
      <ProfilePicker />
      <div class="field language">
        <label class="field__label" for="input-language">
          {t("transcribe.language.label")}{@render mark(["language"])}
        </label>
        <select
          id="input-language"
          value={importer.language}
          onchange={(e) => importer.chooseLanguage(e.currentTarget.value)}
          aria-describedby="input-language-hint"
        >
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
      <div class="field language">
        <label class="field__label" for="speaker-count">
          {t("transcribe.speakers.label")}{@render mark(["speakers"])}
        </label>
        <select
          id="speaker-count"
          disabled={!speakerModelsReady}
          aria-describedby="speaker-count-hint"
          value={importer.speakers === null ? "unknown" : String(importer.speakers)}
          onchange={(e) => {
            const v = e.currentTarget.value;
            importer.speakers = v === "unknown" ? null : Number(v);
          }}
        >
          <option value="unknown">{t("transcribe.speakers.unknown")}</option>
          {#each speakerCounts as n (n)}
            <option value={String(n)}>{formatNumber(n, i18n.locale)}</option>
          {/each}
        </select>
        <p id="speaker-count-hint" class="field__hint">
          {speakerModelsReady ? t("transcribe.speakers.hint") : t("transcribe.speakers.missing")}
        </p>
      </div>
      <div class="field language">
        <label class="field__label" for="whisper-model">{t("transcribe.model")}{@render mark(["model"])}</label>
        <select
          id="whisper-model"
          value={model}
          onchange={(e) => importer.setModel(e.currentTarget.value as (typeof WHISPER_MODELS)[number])}
        >
          {#each WHISPER_MODELS as key (key)}
            <option value={key}>{entryName(key, i18n.locale)}</option>
          {/each}
        </select>
      </div>
      <details class="more-options">
        <summary>{t("options.title")}{@render mark(["mode", "glossary", "replacements", "uncertainBelow", "pausesFrom", "pseudonymize"])}</summary>
        <OptionsForm
          id="import-options"
          {changed}
          options={importer.options}
          onchange={(change) => (importer.options = { ...importer.options, ...change })}
        />
      </details>
      {#if !modelReady}
        <p class="text-secondary">{t("transcribe.needsModel", { name: entryName(model, i18n.locale) })}</p>
      {/if}
      <div class="actions">
        <button class="button" type="button" onclick={chooseFile}>{t("import.chooseAnother")}</button>
        {#if modelReady}
          <button class="button button--primary" type="button" disabled={batch.running} onclick={startTranscription}>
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
      <h1 id="import-title" class="selectable">{recordingName(phase)}</h1>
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
      {#if phase.languagesRatio !== null && phase.languagesRatio < 1 && phase.speakersRatio !== null && phase.speakersRatio >= 1}
        <p class="text-secondary hint" role="status">
          {phase.languagesRatio === 0
            ? t("transcribe.languages.waiting")
            : t("transcribe.languages.running", { percent: formatPercent(phase.languagesRatio, i18n.locale) })}
        </p>
        <progress
          class="secondary-progress"
          aria-label={t("transcribe.languages.progressLabel")}
          max="1"
          value={phase.languagesRatio === 0 ? undefined : phase.languagesRatio}
        ></progress>
      {/if}
      {#if phase.speakersRatio !== null}
        <p class="text-secondary hint">
          {phase.speakersRatio >= 1
            ? t("transcribe.speakers.done")
            : phase.speakersRatio === 0
              ? t("transcribe.speakers.waiting")
              : t("transcribe.speakers.running", { percent: formatPercent(phase.speakersRatio, i18n.locale) })}
        </p>
        <progress
          class="secondary-progress"
          aria-label={t("transcribe.speakers.progressLabel")}
          max="1"
          value={phase.speakersRatio === 0 ? undefined : phase.speakersRatio}
        ></progress>
      {/if}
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
          <p class="text-secondary">
            {phase.merged.speakers.length > 0 ? t("transcribe.done.text") : t("transcribe.done.textNoSpeakers")}
          </p>
        </div>
        <div class="actions">
          <button class="button" type="button" onclick={chooseFile}>{t("import.chooseAnother")}</button>
          <button
            class="button button--primary"
            type="button"
            disabled={phase.saving}
            onclick={async () => {
              const path = await importer.save();
              if (path) onsaved(path);
            }}
          >
            {phase.savedPath === null ? t("export.save") : t("export.saveAgain")}
          </button>
        </div>
      </header>
      <div role="status">
        {#if phase.saving}
          <p class="text-secondary">{t("export.saving")}</p>
        {:else if phase.savedPath !== null}
          {@const savedPath = phase.savedPath}
          <div class="saved">
            <p>
              {phase.dirty ? t("export.unsaved") : t("export.saved", { path: shortPath(savedPath) })}
            </p>
            <button class="button" type="button" onclick={() => revealItemInDir(savedPath)}>{revealLabel}</button>
          </div>
        {/if}
      </div>
      {#if phase.saveError}
        <div class="notice notice--error" role="alert">
          <p>{phase.saveError}</p>
        </div>
      {/if}
      {#if phase.link}
        <label class="keep">
          <input
            type="checkbox"
            checked={phase.keepAudio}
            disabled={phase.keptAudio !== null}
            onchange={(e) => importer.setKeepAudio(e.currentTarget.checked)}
            aria-describedby="keep-audio-hint"
          />
          {t("link.keep")}
        </label>
        <p id="keep-audio-hint" class="field__hint keep__hint">
          {phase.keptAudio ? t("link.kept", { name: fileName(phase.keptAudio) }) : t("link.keepHint")}
        </p>
      {/if}
      <dl class="facts">
        {#if phase.link}
          <dt>{t("link.video")}</dt>
          <dd class="selectable">{recordingName(phase)}</dd>
        {:else}
          <dt>{t("import.ready.file")}</dt>
          <dd class="mono selectable">{fileName(phase.path)}</dd>
        {/if}
        {#if languages.length > 1}
          <dt>{t("transcribe.done.languages")}</dt>
          <dd>{formatList(languages.map((code) => languageName(code, i18n.locale)), i18n.locale)}</dd>
        {:else if phase.transcript.language}
          <dt>{t("transcribe.done.language")}</dt>
          <dd>{languageName(phase.transcript.language, i18n.locale)}</dd>
        {/if}
        {#if phase.merged.speakers.length > 0}
          <dt>{t("transcribe.speakers.count")}</dt>
          <dd>{formatNumber(phase.merged.speakers.length, i18n.locale)}</dd>
        {/if}
        <dt>{t("transcribe.done.duration")}</dt>
        <dd class="mono">{formatTimestamp(phase.transcript.durationSeconds)}</dd>
        <dt>{t("transcribe.model")}</dt>
        <dd>{entryName(phase.transcript.model, i18n.locale)}</dd>
        <dt>{t("transcribe.done.took")}</dt>
        <dd class="mono">{formatTimestamp(phase.elapsedSeconds)}</dd>
      </dl>
      <InterviewForm id="import-interview" interview={phase.interview} onchange={(c) => importer.setInterview(c)} />
      {#if phase.people.length > 0}
        <PeopleList
          people={phase.people}
          merged={phase.merged}
          wavPath={phase.audio.wavPath}
          durationSeconds={phase.transcript.durationSeconds}
          {suggestions}
          onname={(speaker, name) => importer.setName(speaker, name)}
          onrole={(speaker, role) => importer.setRole(speaker, role)}
          languages={settings.inputLanguages}
          onlanguage={phase.mixed ? (speaker, language) => importer.setLanguage(speaker, language) : undefined}
          relanguage={phase.relanguage}
          oncancelrelanguage={() => importer.cancelRelanguage()}
        />
      {/if}
      <h2 class="text-heading">{t("transcribe.done.segments")}</h2>
      {#if phase.speakersFailed}
        <p class="text-secondary" role="status">{t("transcribe.speakers.failed")}</p>
      {/if}
      {#if phase.merged.turns.length === 0}
        <p class="text-secondary">{t("transcribe.done.empty")}</p>
      {:else}
        <ol class="turns selectable" lang={phase.transcript.language ?? undefined}>
          {#each phase.merged.turns as turn, i (i)}
            <li lang={turn.speaker === null ? undefined : personLanguages.get(turn.speaker)}>
              <p class="turn__head">
                {#if turn.speaker !== null}
                  <strong>{names.get(turn.speaker) ?? t("transcribe.speakers.person", { number: turn.speaker + 1 })}</strong>
                {/if}
                <span class="mono text-secondary">{formatTimestamp(turn.start)}</span>
              </p>
              <p>{turn.text}</p>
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
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }

  .more-options {
    width: min(24rem, 80vw);
    text-align: left;
  }

  .more-options summary {
    cursor: default;
    margin-bottom: var(--space-3);
  }

  .center {
    display: grid;
    /* safe: taller content (more options open) starts at the top and scrolls */
    place-content: safe center;
    justify-items: center;
    min-height: 0;
    overflow-y: auto;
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
    flex-wrap: wrap;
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
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .result .facts {
    justify-self: start;
  }

  .text-heading {
    font-size: var(--font-size-md);
  }

  .saved {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .turns {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    max-width: var(--measure);
  }

  .turns li {
    display: grid;
    gap: var(--space-1);
  }

  .turn__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  .paste {
    display: grid;
    gap: var(--space-2);
    width: min(32rem, 80vw);
    text-align: left;
  }

  .paste textarea {
    width: 100%;
    resize: vertical;
  }

  .paste .actions {
    justify-content: end;
  }

  .link {
    display: grid;
    gap: var(--space-2);
    width: min(28rem, 80vw);
    margin-top: var(--space-4);
    text-align: left;
  }

  .link__row {
    display: flex;
    gap: var(--space-2);
  }

  .link__row input {
    flex: 1;
    min-width: 0;
  }

  .link progress {
    width: 100%;
  }

  .link__error {
    color: var(--status-error);
  }

  .link-url {
    max-width: 48ch;
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
  }

  .keep {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .keep-block {
    width: min(24rem, 80vw);
    text-align: left;
  }

  .keep__hint {
    margin-top: calc(-1 * var(--space-3));
  }

  .secondary-progress {
    width: min(16rem, 60vw);
  }

  .drop {
    position: absolute;
    inset: var(--space-3);
    display: grid;
    place-items: center;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    color: var(--accent-ink);
    border: 2px dashed var(--accent-ink);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--surface) 85%, transparent);
    pointer-events: none;
  }
</style>
