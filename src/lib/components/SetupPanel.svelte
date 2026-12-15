<script lang="ts">
  // First-launch setup (#33): download the models and choose input languages
  // on one page. Settings stays the place for later changes.
  import { i18n, systemLocaleTag, t } from "$lib/i18n/index.svelte";
  import { formatFileSize } from "$lib/format";
  import { modelStore } from "$lib/models/store.svelte";
  import { entryName, isWhisperEntry, statusText, type ModelEntry } from "$lib/models/models";
  import { loadWhisperLanguages } from "$lib/languages";
  import { initialInputLanguages } from "$lib/setup";
  import { settings, settingsMeta, setSetting, type WhisperModel } from "$lib/settings.svelte";
  import InputLanguagesSection from "./InputLanguagesSection.svelte";
  import { profileStore } from "$lib/profiles/store.svelte";

  let { onfinish }: { onfinish: () => void } = $props();

  const whisper = $derived(modelStore.entries.filter(isWhisperEntry));
  const speakers = $derived(modelStore.entries.find((e) => e.key === "diarization"));

  // An already downloaded model is the natural choice.
  let choice = $state<WhisperModel>(settings.whisperModel);
  let choiceTouched = false;
  $effect(() => {
    const installed = whisper.find((e) => e.status.state === "installed");
    if (!choiceTouched && installed) choice = installed.key as WhisperModel;
  });

  let running = $state(false);
  const chosen = $derived(whisper.find((e) => e.key === choice));
  const needed = $derived([chosen, speakers].filter((e): e is ModelEntry => !!e));
  const ready = $derived(needed.length > 0 && needed.every((e) => e.status.state === "installed"));
  const downloading = $derived(running || needed.some((e) => e.status.state === "downloading"));
  const remainingBytes = $derived(
    needed.reduce((sum, e) => {
      if (e.status.state === "installed") return sum;
      const got = e.status.state === "missing" ? 0 : e.status.receivedBytes;
      return sum + e.sizeBytes - got;
    }, 0),
  );

  async function download() {
    running = true;
    try {
      await setSetting("whisperModel", choice);
      await profileStore.setStandardModel(choice);
      for (const entry of needed) {
        if (entry.status.state === "installed") continue;
        await modelStore.download(entry);
        if (modelStore.errors[entry.key]) break;
      }
    } finally {
      running = false;
    }
  }

  // Never-saved input languages start from the system language plus English.
  let prefilled = false;
  $effect(() => {
    const tag = systemLocaleTag();
    if (prefilled || !settingsMeta.loaded || tag === null) return;
    prefilled = true;
    if (settingsMeta.storedKeys.includes("inputLanguages")) return;
    void loadWhisperLanguages().then((codes) => setSetting("inputLanguages", initialInputLanguages(tag, codes)));
  });

  async function finish() {
    await setSetting("setupDone", true);
    onfinish();
  }
</script>

<div class="setup">
  <header>
    <h1>{t("setup.title")}</h1>
    <p class="text-secondary">{t("setup.intro")}</p>
  </header>

  <section class="step" aria-labelledby="setup-models-title">
    <h2 id="setup-models-title">{t("setup.models.title")}</h2>
    <p class="text-secondary">{t("setup.models.intro")}</p>

    <div class="group">
      <fieldset disabled={downloading}>
        <legend class="field__label">{t("setup.models.choice")}</legend>
        {#each whisper as entry (entry.key)}
          <label class="option">
            <input
              type="radio"
              name="setup-model"
              value={entry.key}
              checked={choice === entry.key}
              onchange={() => {
                choiceTouched = true;
                choice = entry.key as WhisperModel;
              }}
            />
            <span class="option__text">
              <span class="option__name">
                {entryName(entry.key, i18n.locale)}
                {#if entry.key === "large-v3-turbo"}<span class="badge">{t("setup.models.recommended")}</span>{/if}
              </span>
              <span class="text-secondary">{t(`models.description.${entry.key}`)}</span>
              <span class="text-secondary small">
                {entry.status.state === "installed"
                  ? statusText(entry, i18n.locale)
                  : t("models.size", { size: formatFileSize(entry.sizeBytes, i18n.locale) })}
              </span>
            </span>
          </label>
        {/each}
      </fieldset>

      {#if speakers}
        <p class="text-secondary small">
          {t("setup.models.speakers", { size: formatFileSize(speakers.sizeBytes, i18n.locale) })}
        </p>
      {/if}

      {#if downloading || needed.some((e) => e.status.state !== "missing")}
        <ul class="progress-list">
          {#each needed as entry (entry.key)}
            <li>
              <span>{entryName(entry.key, i18n.locale)}</span>
              <span class="small" class:ok={entry.status.state === "installed"}>{statusText(entry, i18n.locale)}</span>
              {#if entry.status.state === "downloading"}
                <progress
                  max={entry.sizeBytes}
                  value={entry.status.receivedBytes}
                  aria-label={entryName(entry.key, i18n.locale)}
                ></progress>
              {/if}
              {#if modelStore.errors[entry.key]}
                <p class="error small" role="alert">{modelStore.errors[entry.key]}</p>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      {#if ready}
        <p class="ok" role="status">{t("setup.models.ready")}</p>
      {:else if !downloading}
        <button class="button button--primary" type="button" onclick={download}>
          {t("setup.models.download", { size: formatFileSize(remainingBytes, i18n.locale) })}
        </button>
      {/if}
    </div>
  </section>

  <div class="step">
    <InputLanguagesSection />
  </div>

  <footer>
    <button class="button button--primary" type="button" onclick={finish}>{t("setup.finish")}</button>
    {#if !ready}
      <p class="text-secondary small" aria-live="polite">
        {downloading ? t("setup.finishDownloading") : t("setup.finishMissing")}
      </p>
    {/if}
  </footer>
</div>

<style>
  .setup {
    display: grid;
    align-content: start;
    gap: var(--space-6);
    width: min(40rem, 100%);
    margin: 0 auto;
    padding: var(--space-6);
  }

  header,
  .step {
    display: grid;
    gap: var(--space-2);
  }

  .group {
    display: grid;
    gap: var(--space-3);
    justify-items: start;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  fieldset {
    display: grid;
    gap: var(--space-2);
    width: 100%;
  }

  .option {
    display: flex;
    gap: var(--space-3);
    align-items: flex-start;
    padding: var(--space-2) 0;
  }

  .option input {
    margin-top: 0.25em;
  }

  .option__text {
    display: grid;
    gap: var(--space-1);
  }

  .option__name {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--font-weight-medium);
  }

  .badge {
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-regular);
    color: var(--accent-ink);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .progress-list {
    display: grid;
    gap: var(--space-2);
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .progress-list li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    align-items: baseline;
  }

  .progress-list progress,
  .progress-list .error {
    grid-column: 1 / -1;
    width: 100%;
  }

  .ok {
    color: var(--status-success);
  }

  .error {
    color: var(--status-error);
  }

  footer {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
</style>
