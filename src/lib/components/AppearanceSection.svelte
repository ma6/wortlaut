<script lang="ts">
  // Settings › Appearance: colour scheme and interface language (#43), zoom
  // of the transcript view (#39) and the font of the transcript text (#40).
  import { i18n, systemLocale, t } from "$lib/i18n/index.svelte";
  import { formatPercent } from "$lib/format";
  import {
    COLOUR_SCHEMES,
    setSetting,
    settings,
    TRANSCRIPT_FONTS,
    UI_LANGUAGES,
    type UiLanguage,
  } from "$lib/settings.svelte";
  import { zoomed, ZOOM_MAX, ZOOM_MIN, type ZoomAction } from "$lib/zoom";

  const percent = $derived(formatPercent(settings.transcriptZoom, i18n.locale));

  function zoom(action: ZoomAction) {
    void setSetting("transcriptZoom", zoomed(settings.transcriptZoom, action));
  }
</script>

<section class="pane" aria-labelledby="appearance-title">
  <h2 id="appearance-title">{t("appearance.title")}</h2>
  <p class="text-secondary">{t("appearance.intro")}</p>

  <ul class="rows">
    <li class="row">
      <div class="row__text">
        <span class="row__label" id="scheme-label">{t("appearance.colourScheme.label")}</span>
        <p id="scheme-hint" class="row__hint">{t("appearance.colourScheme.hint")}</p>
      </div>
      <div class="segmented" role="radiogroup" aria-labelledby="scheme-label" aria-describedby="scheme-hint">
        {#each COLOUR_SCHEMES as scheme (scheme)}
          <label>
            <input
              type="radio"
              name="colour-scheme"
              value={scheme}
              checked={settings.colourScheme === scheme}
              onchange={() => setSetting("colourScheme", scheme)}
            />
            {t(`appearance.colourScheme.${scheme}`)}
          </label>
        {/each}
      </div>
    </li>

    <li class="row">
      <div class="row__text">
        <label class="row__label" for="ui-language">{t("appearance.language.label")}</label>
        <p id="language-hint" class="row__hint">{t("appearance.language.hint")}</p>
      </div>
      <select
        id="ui-language"
        value={settings.uiLanguage}
        aria-describedby="language-hint"
        onchange={(e) => setSetting("uiLanguage", e.currentTarget.value as UiLanguage)}
      >
        {#each UI_LANGUAGES as language (language)}
          {#if language === "system"}
            <option value="system">
              {t("appearance.language.system", { language: t(`appearance.language.${systemLocale()}`) })}
            </option>
          {:else}
            <option value={language} lang={language}>{t(`appearance.language.${language}`)}</option>
          {/if}
        {/each}
      </select>
    </li>
  </ul>

  <ul class="rows">
    <li class="row">
      <div class="row__text">
        <span class="row__label" id="font-label">{t("appearance.font.label")}</span>
        <p id="font-hint" class="row__hint">{t("appearance.font.hint")}</p>
      </div>
      <div class="segmented" role="radiogroup" aria-labelledby="font-label" aria-describedby="font-hint">
        {#each TRANSCRIPT_FONTS as font (font)}
          <label style:font-family="var(--font-transcript-{font})">
            <input
              type="radio"
              name="transcript-font"
              value={font}
              checked={settings.transcriptFont === font}
              onchange={() => setSetting("transcriptFont", font)}
            />
            {t(`appearance.font.${font}`)}
          </label>
        {/each}
      </div>
    </li>

    <li class="row sample-row">
      <p class="sample" style:font-family="var(--font-transcript-{settings.transcriptFont})">
        <strong>Søren</strong> <span class="mono text-secondary">[00:01:12]</span>
        {t("appearance.font.sample")}
      </p>
    </li>

    <li class="row">
      <div class="row__text">
        <span class="row__label" id="zoom-label">{t("appearance.zoom.label")}</span>
        <p class="row__hint" id="zoom-hint">{t("appearance.zoom.hint")}</p>
      </div>
      <div class="zoom" role="group" aria-labelledby="zoom-label" aria-describedby="zoom-hint">
        <button
          class="button"
          type="button"
          aria-label={t("appearance.zoom.out")}
          disabled={settings.transcriptZoom <= ZOOM_MIN}
          onclick={() => zoom("out")}>−</button
        >
        <output class="zoom__value mono" aria-live="polite">{percent}</output>
        <button
          class="button"
          type="button"
          aria-label={t("appearance.zoom.in")}
          disabled={settings.transcriptZoom >= ZOOM_MAX}
          onclick={() => zoom("in")}>+</button
        >
        <button class="button" type="button" disabled={settings.transcriptZoom === 1} onclick={() => zoom("reset")}>
          {t("appearance.zoom.reset")}
        </button>
      </div>
    </li>
  </ul>
</section>

<style>
  /* Next to a label with a hint, the menu keeps its own width. */
  .row > select {
    flex: none;
    min-width: 12rem;
  }

  .sample-row {
    padding-block: var(--space-3);
  }

  .sample {
    flex: 1;
    max-width: none;
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-sunken);
    line-height: 1.55;
  }

  .sample .mono {
    font-family: var(--font-mono);
  }

  .zoom {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
  }

  .zoom__value {
    min-width: 4.5em;
    text-align: center;
  }
</style>
