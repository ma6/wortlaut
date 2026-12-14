<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri, invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { t } from "$lib/i18n/index.svelte";

  onMount(() => {
    if (!isTauri()) return;
    // The menu item lives in Rust; the window title is translated here.
    const unlisten = listen("menu://open-settings", () => {
      void invoke("open_settings", { title: t("settings.title") });
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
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
    <section class="empty" aria-labelledby="empty-title">
      <h1 id="empty-title">{t("main.empty.title")}</h1>
      <p class="text-secondary">{t("main.empty.text")}</p>
    </section>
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

  .content {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    min-width: 0;
  }

  .empty {
    flex: 1;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }

  .empty p {
    max-width: 44ch;
  }
</style>
