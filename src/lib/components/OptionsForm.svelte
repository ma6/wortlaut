<script lang="ts">
  // The options of one transcription: mode, glossary … Used before
  // transcribing and, with #13, to edit profiles.
  import { t } from "$lib/i18n/index.svelte";
  import { DEFAULT_OPTIONS, MODES, parseGlossary, type TranscriptionOptions } from "$lib/options";
  import { EXPORT_FORMATS } from "$lib/export/subtitles";
  import { formatReplacements, parseReplacements } from "$lib/transcribe/replace";

  interface Props {
    options: TranscriptionOptions;
    /** Prefix for element ids, so two forms can exist at once. */
    id: string;
    onchange: (change: Partial<TranscriptionOptions>) => void;
    /** Fields that differ from the profile; they get a "changed" mark (#13). */
    changed?: ReadonlySet<string>;
  }

  let { options, id, onchange, changed = new Set() }: Props = $props();

  /** A number from the field, or the old value while it is not one. */
  function number(value: string, min: number, max: number, fallback: number): number {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  }
</script>

{#snippet mark(fields: (keyof TranscriptionOptions)[])}
  {#if fields.some((f) => changed.has(f))}<span class="changed-mark">{t("profiles.changed")}</span>{/if}
{/snippet}

<div class="options">
  <fieldset class="field">
    <legend class="field__label">{t("options.mode.label")}{@render mark(["mode"])}</legend>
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
    <label class="field__label" for="{id}-glossary">{t("options.glossary.label")}{@render mark(["glossary"])}</label>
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

  <div class="field">
    <label class="field__label" for="{id}-replacements"
      >{t("options.replacements.label")}{@render mark(["replacements"])}</label
    >
    <textarea
      id="{id}-replacements"
      rows="3"
      spellcheck="false"
      aria-describedby="{id}-replacements-hint"
      value={formatReplacements(options.replacements)}
      onchange={(e) => onchange({ replacements: parseReplacements(e.currentTarget.value) })}
    ></textarea>
    <p class="field__hint" id="{id}-replacements-hint">{t("options.replacements.hint")}</p>
  </div>

  <fieldset class="field">
    <legend class="field__label">{t("options.aids.label")}{@render mark(["uncertainBelow", "pausesFrom"])}</legend>
    <div class="aid">
      <label>
        <input
          type="checkbox"
          checked={options.uncertainBelow !== null}
          onchange={(e) =>
            onchange({ uncertainBelow: e.currentTarget.checked ? DEFAULT_OPTIONS.uncertainBelow : null })}
        />
        {t("options.aids.uncertain")}
      </label>
      {#if options.uncertainBelow !== null}
        {@const below = options.uncertainBelow}
        <label class="amount">
          {t("options.aids.uncertainBelow")}
          <input
            type="number"
            min="5"
            max="95"
            step="5"
            value={Math.round(below * 100)}
            onchange={(e) => onchange({ uncertainBelow: number(e.currentTarget.value, 5, 95, below * 100) / 100 })}
          />
          %
        </label>
      {/if}
    </div>
    <div class="aid">
      <label>
        <input
          type="checkbox"
          checked={options.pausesFrom !== null}
          onchange={(e) => onchange({ pausesFrom: e.currentTarget.checked ? DEFAULT_OPTIONS.pausesFrom : null })}
        />
        {t("options.aids.pauses")}
      </label>
      {#if options.pausesFrom !== null}
        {@const from = options.pausesFrom}
        <label class="amount">
          {t("options.aids.pausesFrom")}
          <input
            type="number"
            min="1"
            max="60"
            step="1"
            value={from}
            onchange={(e) => onchange({ pausesFrom: Math.round(number(e.currentTarget.value, 1, 60, from)) })}
          />
          {t("options.aids.seconds")}
        </label>
      {/if}
    </div>
    <p class="field__hint">{t("options.aids.hint")}</p>
  </fieldset>

  <fieldset class="field" aria-describedby="{id}-formats-hint">
    <legend class="field__label">{t("options.formats.label")}{@render mark(["extraFormats"])}</legend>
    <div class="formats">
      {#each EXPORT_FORMATS as format (format)}
        <label>
          <input
            type="checkbox"
            checked={options.extraFormats.includes(format)}
            onchange={(e) =>
              onchange({
                extraFormats: EXPORT_FORMATS.filter((f) =>
                  f === format ? e.currentTarget.checked : options.extraFormats.includes(f),
                ),
              })}
          />
          {t(`exportFormats.${format}`)}
        </label>
      {/each}
    </div>
    <p class="field__hint" id="{id}-formats-hint">{t("options.formats.hint")}</p>
  </fieldset>

  <div class="field">
    <label class="check">
      <input
        type="checkbox"
        checked={options.pseudonymize}
        aria-describedby="{id}-pseudonymize-hint"
        onchange={(e) => onchange({ pseudonymize: e.currentTarget.checked })}
      />
      <span class="field__label">{t("options.pseudonymize.label")}{@render mark(["pseudonymize"])}</span>
    </label>
    <p class="field__hint" id="{id}-pseudonymize-hint">{t("options.pseudonymize.hint")}</p>
  </div>

  <div class="field">
    <label class="check">
      <input
        type="checkbox"
        checked={options.mixedLanguages}
        aria-describedby="{id}-mixed-hint"
        onchange={(e) => onchange({ mixedLanguages: e.currentTarget.checked })}
      />
      <span class="field__label">{t("options.mixed.label")}{@render mark(["mixedLanguages"])}</span>
    </label>
    <p class="field__hint" id="{id}-mixed-hint">{t("options.mixed.hint")}</p>
  </div>
</div>

<style>
  .options {
    display: grid;
    gap: var(--space-4);
    text-align: left;
  }

  .formats {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
  }

  .aid {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
  }

  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .amount {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-secondary);
  }

  .amount input {
    width: 4.5em;
  }

  textarea {
    width: 100%;
    resize: vertical;
    font: inherit;
  }
</style>
