<script lang="ts">
  // Batch (#16): several recordings with one profile, one after another.
  import { invoke } from "@tauri-apps/api/core";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent } from "$lib/format";
  import { batch, type BatchItem } from "$lib/import/batch.svelte";
  import { importer, shortPath } from "$lib/import/importer.svelte";
  import { fileName } from "$lib/import/text";
  import { profileStore } from "$lib/profiles/store.svelte";
  import { modelStore } from "$lib/models/store.svelte";
  import { entryName } from "$lib/models/models";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { popup, revealLabel } from "$lib/contextmenu";

  interface Props {
    /** Opens a finished transcript in the editor. */
    onopen: (path: string) => void;
    /** Back to the single import. */
    onclose: () => void;
  }

  let { onopen, onclose }: Props = $props();

  const profile = $derived(batch.profile);
  const model = $derived(profile?.options.model ?? null);
  const modelReady = $derived(model !== null && modelStore.isInstalled(model));
  const speakerModelsReady = $derived(
    modelStore.isInstalled("pyannote-segmentation-3.0") && modelStore.isInstalled("campplus-voxceleb"),
  );
  const importBusy = $derived(
    ["probing", "converting", "transcribing"].includes(importer.phase.name),
  );
  const waiting = $derived(batch.items.filter((i) => i.state.name === "waiting").length);
  const retry = $derived(
    batch.items.filter((i) => i.state.name === "cancelled" || i.state.name === "failed").length,
  );
  const startable = $derived(!batch.running && !importBusy && modelReady && waiting + retry > 0);

  async function chooseFolder() {
    const folder = await openDialog({ directory: true, multiple: false });
    if (typeof folder === "string") batch.folder = folder;
  }

  function openSettings() {
    void invoke("open_settings", { title: t("settings.title"), section: "models" });
  }

  /** Right click on a finished file (#110): open the transcript or show it in Finder. */
  function onFileMenu(event: MouseEvent, item: BatchItem) {
    if (item.state.name !== "done") return;
    const path = item.state.path;
    event.preventDefault();
    void popup(
      [
        { id: "open", text: t("batch.open"), action: () => onopen(path) },
        { id: "reveal", text: revealLabel(), action: () => void revealItemInDir(path) },
      ],
      { x: event.clientX, y: event.clientY },
    );
  }

  function status(item: BatchItem): string {
    const s = item.state;
    switch (s.name) {
      case "waiting":
        return t("batch.state.waiting");
      case "running":
        return s.step === "preparing" || s.ratio === 0
          ? t("batch.state.preparing")
          : t("batch.state.running", { percent: formatPercent(s.ratio, i18n.locale) });
      case "done":
        return t("batch.state.done", { path: shortPath(s.path) });
      case "failed":
      case "skipped":
        return s.reason;
      case "cancelled":
        return t("batch.state.cancelled");
    }
  }
</script>

<section class="batch" aria-labelledby="batch-title" aria-busy={batch.running}>
  <header class="batch__header">
    <div>
      <h1 id="batch-title">{t("batch.title")}</h1>
      <p class="text-secondary">{t("batch.intro", { count: batch.items.length })}</p>
    </div>
    <div class="actions">
      {#if batch.running}
        <button class="button" type="button" onclick={() => batch.cancel()}>{t("batch.cancel")}</button>
      {:else}
        <button class="button" type="button" onclick={onclose}>{t("batch.close")}</button>
        {#if modelReady}
          <button class="button button--primary" type="button" disabled={!startable} onclick={() => batch.start(speakerModelsReady)}>
            {waiting === 0 && retry > 0 ? t("batch.retry") : t("batch.start")}
          </button>
        {:else}
          <button class="button button--primary" type="button" onclick={openSettings}>
            {t("transcribe.openSettings")}
          </button>
        {/if}
      {/if}
    </div>
  </header>

  {#if !modelReady && model}
    <p class="text-secondary">{t("transcribe.needsModel", { name: entryName(model, i18n.locale) })}</p>
  {/if}
  {#if importBusy && !batch.running}
    <p class="text-secondary" role="status">{t("batch.importBusy")}</p>
  {/if}

  <div class="settings">
    <div class="field">
      <label class="field__label" for="batch-profile">{t("profiles.label")}</label>
      <select
        id="batch-profile"
        disabled={batch.running}
        value={profile?.id}
        onchange={(e) => (batch.profileId = e.currentTarget.value)}
        aria-describedby="batch-profile-hint"
      >
        {#each profileStore.list as p (p.id)}
          <option value={p.id}>{p.name}</option>
        {/each}
      </select>
      <p id="batch-profile-hint" class="field__hint">{t("batch.profileHint")}</p>
    </div>
    <fieldset class="field target">
      <legend class="field__label">{t("batch.target.legend")}</legend>
      <label>
        <input
          type="radio"
          name="batch-target"
          checked={batch.folder === null}
          disabled={batch.running}
          onchange={() => (batch.folder = null)}
        />
        {t("batch.target.beside")}
      </label>
      <label>
        <input
          type="radio"
          name="batch-target"
          checked={batch.folder !== null}
          disabled={batch.running}
          onchange={() => void chooseFolder()}
        />
        {t("batch.target.folder")}
      </label>
      {#if batch.folder !== null}
        <p class="field__hint folder">
          <span class="mono selectable">{batch.folder}</span>
          <button class="button" type="button" disabled={batch.running} onclick={chooseFolder}>
            {t("batch.target.change")}
          </button>
        </p>
      {/if}
      <p class="field__hint">{t("batch.target.hint")}</p>
    </fieldset>
  </div>

  <h2 class="text-heading">{t("batch.files")}</h2>
  <ol class="files">
    {#each batch.items as item (item.path)}
      <li class="file file--{item.state.name}" oncontextmenu={(e) => onFileMenu(e, item)}>
        <span class="mono selectable file__name">{fileName(item.path)}</span>
        <span class="file__status" aria-live={item.state.name === "running" ? "off" : undefined}>
          {status(item)}
          {#if item.state.name === "done" && item.state.tracks > 1}
            <br /><span class="text-secondary">{t("batch.firstTrack", { count: item.state.tracks })}</span>
          {/if}
        </span>
        {#if item.state.name === "done"}
          {@const path = item.state.path}
          <button class="button" type="button" onclick={() => onopen(path)}>{t("batch.open")}</button>
        {:else if item.state.name === "running"}
          <progress
            aria-label={t("batch.progressLabel", { name: fileName(item.path) })}
            max="1"
            value={item.state.ratio === 0 ? undefined : item.state.ratio}
          ></progress>
        {/if}
      </li>
    {/each}
  </ol>
</section>

<style>
  .batch {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-6);
    overflow-y: auto;
    min-height: 0;
    flex: 1;
  }

  .batch__header {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  :global([data-platform="windows"]) .actions {
    flex-direction: row-reverse;
  }

  .settings {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
  }

  .settings .field {
    width: min(24rem, 80vw);
  }

  .settings select {
    width: 100%;
  }

  .target {
    border: 0;
    padding: 0;
    margin: 0;
  }

  .target label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) 0;
  }

  .folder {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
  }

  .text-heading {
    font-size: var(--font-size-md);
  }

  .files {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    max-width: var(--measure);
  }

  .file {
    display: grid;
    grid-template-columns: minmax(8rem, 1fr) minmax(10rem, 2fr) auto;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: var(--border-width) solid var(--separator);
  }

  .file__name {
    overflow-wrap: anywhere;
  }

  .file--failed .file__status {
    color: var(--status-error);
  }

  .file--waiting .file__status,
  .file--cancelled .file__status,
  .file--skipped .file__status {
    color: var(--text-secondary);
  }

  progress {
    width: 8rem;
    accent-color: var(--accent);
  }
</style>
