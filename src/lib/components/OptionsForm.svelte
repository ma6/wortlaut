<script lang="ts">
  // The options of one transcription: mode, glossary … Used before
  // transcribing and, with #13, to edit profiles.
  import { t } from "$lib/i18n/index.svelte";
  import { MODES, parseGlossary, type TranscriptionOptions } from "$lib/options";

  interface Props {
    options: TranscriptionOptions;
    /** Prefix for element ids, so two forms can exist at once. */
    id: string;
    onchange: (change: Partial<TranscriptionOptions>) => void;
  }

  let { options, id, onchange }: Props = $props();
</script>

<div class="options">
  <fieldset class="field">
    <legend class="field__label">{t("options.mode.label")}</legend>
    <div class="segmented">
      {#each MODES as mode (mode)}
        <label>
          <input
            type="radio"
            name="{id}-mode"
            value={mode}
            checked={options.mode === mode}
            onchange={() => onchange({ mode })}
          />
          {t(`options.mode.${mode}`)}
        </label>
      {/each}
    </div>
    <p class="field__hint">{t(`options.mode.${options.mode}Hint`)}</p>
  </fieldset>

  <div class="field">
    <label class="field__label" for="{id}-glossary">{t("options.glossary.label")}</label>
    <textarea
      id="{id}-glossary"
      rows="3"
      spellcheck="false"
      aria-describedby="{id}-glossary-hint"
      value={options.glossary.join("\n")}
      onchange={(e) => onchange({ glossary: parseGlossary(e.currentTarget.value) })}
    ></textarea>
    <p class="field__hint" id="{id}-glossary-hint">{t("options.glossary.hint")}</p>
  </div>
</div>

<style>
  .options {
    display: grid;
    gap: var(--space-4);
    text-align: left;
  }

  textarea {
    width: 100%;
    resize: vertical;
    font: inherit;
  }
</style>
