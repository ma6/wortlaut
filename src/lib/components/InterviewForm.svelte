<script lang="ts">
  // Study, participant ID, moderator and recording date of one interview
  // (#9), in the import and in the editor. Empty fields stay out of the file.
  import { t } from "$lib/i18n/index.svelte";
  import { isIsoDate, type Interview } from "$lib/export/interview";

  interface Props {
    interview: Interview;
    /** Prefix for element ids, so two forms can exist at once. */
    id: string;
    /** "input" reports every keystroke, "change" only finished edits. */
    on?: "input" | "change";
    onchange: (change: Partial<Interview>) => void;
  }

  let { interview, id, on = "input", onchange }: Props = $props();

  const fields = ["study", "participant", "moderator"] as const;

  function handler(key: keyof Interview) {
    return (e: Event & { currentTarget: HTMLInputElement }) => {
      const value = e.currentTarget.value;
      // An unfinished date in the date field is "", keep the old one then.
      if (key === "recorded" && value !== "" && !isIsoDate(value)) return;
      onchange({ [key]: value });
    };
  }
</script>

<section class="interview" aria-labelledby="{id}-title">
  <h2 id="{id}-title">{t("interview.title")}</h2>
  <div class="grid">
    {#each fields as key (key)}
      <div class="field">
        <label class="field__label" for="{id}-{key}">{t(`interview.${key}`)}</label>
        <input
          id="{id}-{key}"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder={t(`interview.${key}Placeholder`)}
          value={interview[key]}
          oninput={on === "input" ? handler(key) : undefined}
          onchange={on === "change" ? handler(key) : undefined}
        />
      </div>
    {/each}
    <div class="field">
      <label class="field__label" for="{id}-recorded">{t("interview.recorded")}</label>
      <input id="{id}-recorded" type="date" value={interview.recorded} onchange={handler("recorded")} />
    </div>
  </div>
</section>

<style>
  .interview {
    display: grid;
    gap: var(--space-2);
    max-width: var(--measure);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: var(--space-2) var(--space-3);
  }

  input {
    width: 100%;
  }
</style>
