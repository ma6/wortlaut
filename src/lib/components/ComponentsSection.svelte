<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatFileSize } from "$lib/format";
  import { modelStore } from "$lib/models/store.svelte";
  import { entryName, isWhisperEntry, statusText, type ModelEntry } from "$lib/models/models";
  import { tool } from "$lib/link/tool.svelte";
  import { TOOL_SIZE_BYTES } from "$lib/link/types";

  onMount(() => {
    if (!isTauri()) return;
    const stops = [modelStore.init(), tool.init()];
    return () => stops.forEach((stop) => void stop.then((s) => s()));
  });

  const whisper = $derived(modelStore.entries.filter(isWhisperEntry));
  const diarization = $derived(modelStore.entries.find((e) => e.key === "diarization"));
  const names = $derived(modelStore.entries.find((e) => e.key === "names"));

  async function confirmDelete(entry: ModelEntry) {
    const name = entryName(entry.key, i18n.locale);
    const ok = await ask(t("models.confirmDelete.message", { size: formatFileSize(entry.sizeBytes, i18n.locale) }), {
      title: t("models.confirmDelete.title", { name }),
      kind: "warning",
      okLabel: t("models.confirmDelete.confirm"),
      cancelLabel: t("models.confirmDelete.cancel"),
    });
    if (ok) await modelStore.remove(entry);
  }
</script>

{#snippet row(entry: ModelEntry)}
  {@const name = entryName(entry.key, i18n.locale)}
  {@const s = entry.status.state}
  <div class="model">
    <div class="model__text">
      <h3>{name}</h3>
      <p class="text-secondary">{t(`models.description.${entry.key}`)}</p>
      <p class="model__status" class:model__status--ok={s === "installed"}>
        {statusText(entry, i18n.locale)}
        {#if s === "missing"}<span class="text-secondary"> · {t("models.size", { size: formatFileSize(entry.sizeBytes, i18n.locale) })}</span>{/if}
      </p>
      {#if s === "downloading"}
        <progress max={entry.sizeBytes} value={entry.status.state === "downloading" ? entry.status.receivedBytes : 0} aria-label={statusText(entry, i18n.locale)}></progress>
      {/if}
      {#if modelStore.errors[entry.key]}
        <p class="model__error" role="alert">{modelStore.errors[entry.key]}</p>
      {/if}
    </div>
    <div class="model__actions">
      {#if s === "missing"}
        <button class="button" type="button" aria-label={t("models.action.downloadNamed", { name })} onclick={() => modelStore.download(entry)}>
          {t("models.action.download")}
        </button>
      {:else if s === "partial"}
        <button class="button" type="button" aria-label={t("models.action.resumeNamed", { name })} onclick={() => modelStore.download(entry)}>
          {t("models.action.resume")}
        </button>
      {:else if s === "downloading"}
        <button class="button" type="button" aria-label={t("models.action.cancelNamed", { name })} onclick={() => modelStore.cancel(entry)}>
          {t("models.action.cancel")}
        </button>
      {/if}
      {#if s === "installed" || s === "partial"}
        <button class="button" type="button" aria-label={t("models.action.deleteNamed", { name })} onclick={() => confirmDelete(entry)}>
          {t("models.action.delete")}
        </button>
      {/if}
    </div>
  </div>
{/snippet}

<section class="models" aria-labelledby="models-title">
  <h2 id="models-title">{t("models.title")}</h2>
  <p class="text-secondary">{t("models.intro")}</p>

  <div class="group">
    <h3 class="group__title">{t("models.whisper.title")}</h3>
    {#each whisper as entry (entry.key)}
      {@render row(entry)}
    {/each}

  </div>

  {#if diarization}
    <div class="group">
      {@render row(diarization)}
    </div>
  {/if}

  {#if names}
    <div class="group">
      <h3 class="group__title">{t("models.optional")}</h3>
      {@render row(names)}
    </div>
  {/if}

  <!-- yt-dlp for links (#19): loaded from its own releases, not bundled.
       A program, not a model, so it has a group of its own (#85). -->
  <div class="group">
    <h3 class="group__title">{t("models.tools")}</h3>
    <div class="model">
      <div class="model__text">
        <h3>{t("link.tool.name")}</h3>
        <p class="text-secondary">{t("link.tool.description")}</p>
        <p class="model__status" class:model__status--ok={tool.installed}>
          {#if tool.installing}
            {t("link.tool.installing")}
          {:else if tool.installed}
            {tool.status?.version ? t("link.tool.version", { version: tool.status.version }) : t("link.tool.installed")}
          {:else}
            {t("link.tool.missing")}<span class="text-secondary">
              · {t("models.size", { size: formatFileSize(TOOL_SIZE_BYTES, i18n.locale) })}</span
            >
          {/if}
        </p>
        {#if tool.installing}
          <progress
            max={tool.progress?.totalBytes ?? undefined}
            value={tool.progress?.totalBytes ? tool.progress.receivedBytes : undefined}
            aria-label={t("link.tool.installing")}
          ></progress>
        {/if}
        {#if tool.error}
          <p class="model__error" role="alert">{tool.error}</p>
        {/if}
      </div>
      <div class="model__actions">
        {#if !tool.installed}
          <button class="button" type="button" disabled={tool.installing} onclick={() => tool.install()}>
            {t("models.action.download")}
          </button>
        {:else}
          <button class="button" type="button" disabled={tool.installing} onclick={() => tool.install()}>
            {t("link.tool.update")}
          </button>
          <button class="button" type="button" disabled={tool.installing} onclick={() => tool.remove()}>
            {t("models.action.delete")}
          </button>
        {/if}
      </div>
    </div>
  </div>
</section>

<style>
  .models {
    display: grid;
    gap: var(--space-3);
  }

  .group {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  .group__title {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .model {
    display: flex;
    gap: var(--space-4);
    align-items: flex-start;
    justify-content: space-between;
  }

  /* The border sits on a wrapper: on a fieldset it would cut through the legend. */
  .model + .model,

  .model__text {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .model__status {
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
  }

  .model__status--ok {
    color: var(--status-success);
  }

  .model__error {
    font-size: var(--font-size-sm);
    color: var(--status-error);
  }

  .model__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    flex: none;
  }

  progress {
    width: 100%;
    accent-color: var(--accent);
  }
</style>
