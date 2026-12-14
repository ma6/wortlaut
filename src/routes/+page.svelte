<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri, invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { t } from "$lib/i18n/index.svelte";
  import ImportPanel from "$lib/components/ImportPanel.svelte";
  import SetupPanel from "$lib/components/SetupPanel.svelte";
  import { modelStore } from "$lib/models/store.svelte";
  import { settings, settingsMeta, setSetting } from "$lib/settings.svelte";
  import { setupNeeded } from "$lib/setup";

  onMount(() => {
    if (!isTauri()) return;
    // The menu item lives in Rust; the window title is translated here.
    const cleanups = [
      listen("menu://open-settings", () => {
        void invoke("open_settings", { title: t("settings.title") });
      }),
      modelStore.init(),
    ];
    return () => cleanups.forEach((c) => void c.then((stop) => stop()));
  });

  // Decided once per start, so the setup does not vanish when a download
  // finishes while the input languages are still being chosen.
  let showSetup = $state<boolean | null>(isTauri() ? null : false);
  $effect(() => {
    if (showSetup !== null || !settingsMeta.loaded) return;
    const needed = setupNeeded(settings.setupDone, modelStore.entries);
    if (needed === null) return;
    showSetup = needed;
    if (!needed && !settings.setupDone) void setSetting("setupDone", true);
  });
</script>

<div class="app">
  <nav class="sidebar" aria-labelledby="sidebar-title">
    <div class="titlebar" data-tauri-drag-region></div>
    <h2 id="sidebar-title" class="sidebar__title">{t("sidebar.title")}</h2>
    <p class="sidebar__empty text-secondary">{t("sidebar.empty")}</p>
  </nav>

  <main class="content">
    <div class="titlebar" data-tauri-drag-region></div>
    {#if showSetup}
      <div class="scroll"><SetupPanel onfinish={() => (showSetup = false)} /></div>
    {:else if showSetup === false}
      <ImportPanel />
    {/if}
  </main>
</div>

<style>
  .app {
    display: grid;
    grid-template-columns: var(--sidebar-width) 1fr;
    height: 100vh;
    overflow: hidden;
  }

  .titlebar {
    height: var(--titlebar-height);
    flex: none;
  }

  .sidebar {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 0 var(--space-4) var(--space-4);
    background: var(--sidebar);
    border-right: var(--border-width) solid var(--separator);
  }

  .sidebar__title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--text-secondary);
  }

  .sidebar__empty {
    font-size: var(--font-size-sm);
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .content {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    min-width: 0;
    /* A grid item grows with its content unless told otherwise; then nothing scrolls. */
    min-height: 0;
  }
</style>
