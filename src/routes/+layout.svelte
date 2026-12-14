<script lang="ts">
  import "$lib/styles/tokens.css";
  import "$lib/styles/platform/macos.css";
  import "$lib/styles/base.css";

  import { onMount, type Snippet } from "svelte";
  import { isTauri, invoke } from "@tauri-apps/api/core";
  import { i18n, setSystemLocaleTag, systemLocale } from "$lib/i18n/index.svelte";
  import { loadSettings } from "$lib/settings.svelte";
  import { followSystemTheme } from "$lib/theme";
  import { detectPlatform } from "$lib/platform";
  import { announcer } from "$lib/announcer.svelte";

  let { children }: { children: Snippet } = $props();

  onMount(() => {
    document.documentElement.dataset.platform = detectPlatform();
    // Rust builds the menu in the system language at start; only the
    // webview needs the tag, because navigator.language follows the bundle.
    if (isTauri()) void invoke<string>("system_locale").then(setSystemLocaleTag);
    void loadSettings();
    return followSystemTheme();
  });

  $effect(() => {
    i18n.locale = systemLocale();
  });
</script>

<div class="visually-hidden" role="status" aria-live="polite">{announcer.message}</div>

{@render children()}
