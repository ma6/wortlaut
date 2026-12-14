<script lang="ts">
  import "$lib/styles/tokens.css";
  import "$lib/styles/platform/macos.css";
  import "$lib/styles/base.css";

  import { onMount, type Snippet } from "svelte";
  import { isTauri, invoke } from "@tauri-apps/api/core";
  import { i18n, setSystemLocaleTag, systemLocale } from "$lib/i18n/index.svelte";
  import { settings, loadSettings } from "$lib/settings.svelte";
  import { applyAppearance } from "$lib/theme";
  import { detectPlatform } from "$lib/platform";
  import { announcer } from "$lib/announcer.svelte";

  let { children }: { children: Snippet } = $props();

  onMount(() => {
    document.documentElement.dataset.platform = detectPlatform();
    if (isTauri()) void invoke<string>("system_locale").then(setSystemLocaleTag);
    void loadSettings();
  });

  $effect(() => {
    void applyAppearance(settings.appearance);
  });

  $effect(() => {
    const locale = settings.uiLanguage === "system" ? systemLocale() : settings.uiLanguage;
    i18n.locale = locale;
    if (isTauri()) void invoke("set_menu_language", { lang: locale });
  });
</script>

<div class="visually-hidden" role="status" aria-live="polite">{announcer.message}</div>

{@render children()}
