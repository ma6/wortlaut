<script lang="ts">
  // Settings › Appearance: zoom of the transcript view (#39) and the font of
  // the transcript text (#40).
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent } from "$lib/format";
  import { setSetting, settings, TRANSCRIPT_FONTS } from "$lib/settings.svelte";
  import { zoomed, ZOOM_MAX, ZOOM_MIN, type ZoomAction } from "$lib/zoom";

  const percent = $derived(formatPercent(settings.transcriptZoom, i18n.locale));

  function zoom(action: ZoomAction) {
    void setSetting("transcriptZoom", zoomed(settings.transcriptZoom, action));
  }
</script>

<section class="appearance" aria-labelledby="appearance-title">
  <h2 id="appearance-title">{t("appearance.title")}</h2>
  <p class="text-secondary">{t("appearance.intro")}</p>

  <div class="group">
    <fieldset class="field fonts">
      <legend class="field__label">{t("appearance.font.label")}</legend>
      <div class="segmented">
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
      <p class="sample" style:font-family="var(--font-transcript-{settings.transcriptFont})">
        <strong>Søren</strong> <span class="mono text-secondary">[00:01:12]</span>
        {t("appearance.font.sample")}
      </p>
      <p class="field__hint">{t("appearance.font.hint")}</p>
    </fieldset>

    <div class="row">
      <div>
        <p class="field__label" id="zoom-label">{t("appearance.zoom.label")}</p>
        <p class="field__hint" id="zoom-hint">{t("appearance.zoom.hint")}</p>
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
    </div>
  </div>
</section>

<style>
  .appearance {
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

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .row {
    padding-top: var(--space-4);
    border-top: var(--border-width) solid var(--separator);
  }

  .sample {
    margin: 0;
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
    align-items: center;
    gap: var(--space-2);
  }

  .zoom__value {
    min-width: 4.5em;
    text-align: center;
  }
</style>
