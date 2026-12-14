<script lang="ts">
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { t } from "$lib/i18n/index.svelte";
  import ModelsSection from "$lib/components/ModelsSection.svelte";
  import InputLanguagesSection from "$lib/components/InputLanguagesSection.svelte";
  import ProfilesSection from "$lib/components/ProfilesSection.svelte";

  $effect(() => {
    const title = t("settings.title");
    if (isTauri()) void getCurrentWindow().setTitle(title);
    document.title = title;
  });
</script>

<main class="settings">
  <h1 class="visually-hidden">{t("settings.title")}</h1>
  <InputLanguagesSection />

  <ProfilesSection />

  <ModelsSection />
</main>

<style>
  .settings {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    min-height: 100vh;
    padding: var(--space-5) var(--space-6);
    background: var(--window);
  }
</style>
