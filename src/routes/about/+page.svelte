<script lang="ts">
  // About window (#14): version, the app's licence and the third-party
  // notices bundled with it. Opened from the app menu.
  import { getVersion } from "@tauri-apps/api/app";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { t } from "$lib/i18n/index.svelte";

  type Kind = "license" | "notices";

  let version = $state<string | null>(null);
  let shown = $state<Kind | null>(null);
  let text = $state("");
  let error = $state<string | null>(null);

  $effect(() => {
    const title = t("about.title");
    if (isTauri()) void getCurrentWindow().setTitle(title);
    document.title = title;
  });

  $effect(() => {
    if (isTauri()) void getVersion().then((v) => (version = v));
  });

  async function show(kind: Kind) {
    if (shown === kind) {
      shown = null;
      return;
    }
    shown = kind;
    text = "";
    error = null;
    try {
      text = isTauri() ? await invoke<string>("licence_text", { kind }) : "";
    } catch {
      error = t("about.unavailable");
    }
  }
</script>

<main class="about">
  <header>
    <h1>{t("app.name")}</h1>
    {#if version}<p class="text-secondary">{t("about.version", { version })}</p>{/if}
    <p>{t("about.tagline")}</p>
    <p class="text-secondary">{t("about.licence")}</p>
  </header>

  <div class="actions">
    <button class="button" type="button" aria-expanded={shown === "license"} onclick={() => show("license")}>
      {t("about.showLicense")}
    </button>
    <button class="button" type="button" aria-expanded={shown === "notices"} onclick={() => show("notices")}>
      {t("about.showNotices")}
    </button>
  </div>

  {#if shown}
    {#if error}
      <p role="alert">{error}</p>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <pre
        class="text selectable"
        tabindex="0"
        aria-label={shown === "license" ? t("about.showLicense") : t("about.showNotices")}>{text}</pre>
    {/if}
  {/if}
</main>

<style>
  .about {
    display: grid;
    grid-template-rows: auto auto 1fr;
    gap: var(--space-4);
    height: 100vh;
    padding: var(--space-5) var(--space-6);
    background: var(--window);
  }

  header {
    display: grid;
    gap: var(--space-1);
    text-align: center;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }

  .text {
    min-height: 0;
    margin: 0;
    padding: var(--space-3);
    overflow: auto;
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    white-space: pre-wrap;
    background: var(--surface-sunken);
    border-radius: var(--radius);
  }
</style>
