<script lang="ts">
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { t, systemLocale } from "$lib/i18n/index.svelte";
  import { settings, setSetting, type Appearance, type UiLanguage } from "$lib/settings.svelte";
  import ModelsSection from "$lib/components/ModelsSection.svelte";

  const appearances: Appearance[] = ["system", "light", "dark"];

  $effect(() => {
    const title = t("settings.title");
    if (isTauri()) void getCurrentWindow().setTitle(title);
    document.title = title;
  });

  function onLanguageChange(event: Event) {
    void setSetting("uiLanguage", (event.currentTarget as HTMLSelectElement).value as UiLanguage);
  }
</script>

<main class="settings">
  <h1 class="visually-hidden">{t("settings.title")}</h1>
  <h2>{t("settings.general")}</h2>

  <fieldset class="field" aria-describedby="appearance-hint">
    <legend class="field__label">{t("settings.appearance.label")}</legend>
    <div class="segmented">
      {#each appearances as value (value)}
        <label>
          <input
            type="radio"
            name="appearance"
            {value}
            checked={settings.appearance === value}
            onchange={() => setSetting("appearance", value)}
          />
          {t(`settings.appearance.${value}`)}
        </label>
      {/each}
    </div>
    <p id="appearance-hint" class="field__hint">{t("settings.appearance.hint")}</p>
  </fieldset>

  <div class="field">
    <label class="field__label" for="ui-language">{t("settings.language.label")}</label>
    <select id="ui-language" value={settings.uiLanguage} onchange={onLanguageChange} aria-describedby="language-hint">
      <option value="system">
        {t("settings.language.system", { language: t(`settings.language.${systemLocale()}`) })}
      </option>
      <option value="de" lang="de">{t("settings.language.de")}</option>
      <option value="en" lang="en">{t("settings.language.en")}</option>
    </select>
    <p id="language-hint" class="field__hint">{t("settings.language.hint")}</p>
  </div>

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

  fieldset {
    border: 0;
    padding: 0;
    min-width: 0;
  }

  legend {
    padding: 0;
    margin-bottom: var(--space-2);
  }

  select {
    justify-self: start;
    min-width: 16rem;
  }
</style>
