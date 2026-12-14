<script lang="ts">
  // A name found in the interview (#34), shown under an empty name field.
  // Nothing is filled in until the user takes it.
  import { t } from "$lib/i18n/index.svelte";
  import type { NameSuggestion } from "$lib/names/detect";

  interface Props {
    suggestion: NameSuggestion;
    /** Who the field belongs to, for the button's label. */
    who: string;
    ontake: (name: string) => void;
  }

  let { suggestion, who, ontake }: Props = $props();
</script>

<div class="hint">
  <p>
    {t("names.suggestion", { name: suggestion.name })}
    <q class="text-secondary">{suggestion.quote}</q>
  </p>
  <button
    class="button"
    type="button"
    aria-label={t("names.takeFor", { name: suggestion.name, who })}
    onclick={() => ontake(suggestion.name)}
  >
    {t("names.take")}
  </button>
</div>

<style>
  .hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    margin-top: var(--space-1);
    font-size: var(--font-size-sm);
  }

  p {
    flex: 1 1 12rem;
  }

  q {
    display: block;
  }
</style>
