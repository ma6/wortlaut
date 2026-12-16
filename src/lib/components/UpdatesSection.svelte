<script lang="ts">
  // Settings › Updates (#56): check at launch, the installed version and a
  // check by hand. "Install" hands over to the main window (#69): only it
  // knows about running and unsaved work and asks before the restart.
  import { onMount } from "svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { isTauri } from "@tauri-apps/api/core";
  import { emitTo } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { t } from "$lib/i18n/index.svelte";
  import { RELEASES_URL } from "$lib/links";
  import { setSetting, settings } from "$lib/settings.svelte";
  import { UPDATE_FOUND, UPDATE_INSTALL, updater } from "$lib/update/updater.svelte";

  let version = $state("");
  onMount(() => {
    if (isTauri()) void getVersion().then((v) => (version = v));
  });

  /** The main window shows the notice and installs (#56). */
  async function checkNow() {
    await updater.check(false);
    if (updater.phase.name === "available" && isTauri()) await emitTo("main", UPDATE_FOUND);
  }

  /** The main window comes to the front and installs; settings close. */
  async function install() {
    if (!isTauri()) return;
    await emitTo("main", UPDATE_INSTALL);
    await getCurrentWindow().close();
  }

  function openNotes(event: MouseEvent) {
    event.preventDefault();
    void openUrl(RELEASES_URL);
  }

  const phase = $derived(updater.phase);
  const installable = $derived(phase.name === "available" || (phase.name === "failed" && phase.version !== null));
  const result = $derived.by(() => {
    switch (phase.name) {
      case "checking":
        return t("update.checking");
      case "current":
        return t("update.upToDate");
      case "available":
      case "downloading":
      case "ready":
        return `${t("update.available", { version: phase.version })}.`;
      case "failed":
        return phase.version === null ? phase.message : t("update.available", { version: phase.version });
      default:
        return "";
    }
  });
</script>

<section class="updates" aria-labelledby="updates-title">
  <h2 id="updates-title">{t("update.title")}</h2>
  <p class="text-secondary">{t("update.intro")}</p>

  <div class="group">
    <div class="field">
      <label class="check">
        <input
          type="checkbox"
          checked={settings.checkForUpdates}
          aria-describedby="updates-auto-hint"
          onchange={(e) => setSetting("checkForUpdates", e.currentTarget.checked)}
        />
        <span class="field__label">{t("update.auto.label")}</span>
      </label>
      <p class="field__hint" id="updates-auto-hint">{t("update.auto.hint")}</p>
    </div>

    <div class="row">
      <p class="field__label">{version ? t("update.current", { version }) : ""}</p>
      <button
        class="button"
        type="button"
        disabled={phase.name === "checking" || phase.name === "downloading" || phase.name === "ready"}
        onclick={() => void checkNow()}
      >
        {t("update.checkNow")}
      </button>
    </div>
    <div class="result">
      <p role="status">{result}</p>
      {#if installable}
        <button class="button" type="button" onclick={() => void install()}>{t("update.install")}</button>
      {/if}
      {#if updater.version}
        <a href={RELEASES_URL} title={t("about.opensInBrowser")} onclick={openNotes}>{t("update.notes")}</a>
      {/if}
    </div>
  </div>
</section>

<style>
  .updates {
    display: grid;
    gap: var(--space-3);
  }

  .group {
    display: grid;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-4);
    border-top: var(--border-width) solid var(--separator);
  }

  .row p {
    margin: 0;
  }

  .result {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
  }

  .result p {
    margin: 0;
  }

  .result a {
    color: var(--accent-ink);
  }
</style>
