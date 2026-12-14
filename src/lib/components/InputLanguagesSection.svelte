<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { announce } from "$lib/announcer.svelte";
  import { addableLanguages, languageOptions, loadWhisperLanguages } from "$lib/languages";
  import { languageName } from "$lib/import/text";
  import { settings, setSetting } from "$lib/settings.svelte";

  let all = $state<string[]>([]);
  let toAdd = $state("");

  onMount(() => {
    if (isTauri()) void loadWhisperLanguages().then((codes) => (all = codes));
  });

  const chosen = $derived(languageOptions(settings.inputLanguages, i18n.locale));
  const addable = $derived(addableLanguages(all, settings.inputLanguages, i18n.locale));
  const onlyOne = $derived(settings.inputLanguages.length === 1);

  $effect(() => {
    if (!addable.some((l) => l.code === toAdd)) toAdd = addable[0]?.code ?? "";
  });

  function add() {
    if (!toAdd) return;
    const name = languageName(toAdd, i18n.locale);
    void setSetting("inputLanguages", [...settings.inputLanguages, toAdd]);
    announce(t("settings.inputLanguages.added", { name }));
  }

  function remove(code: string) {
    if (onlyOne) return;
    const name = languageName(code, i18n.locale);
    void setSetting(
      "inputLanguages",
      settings.inputLanguages.filter((c) => c !== code),
    );
    announce(t("settings.inputLanguages.removed", { name }));
  }
</script>

<section class="languages" aria-labelledby="input-languages-title">
  <h2 id="input-languages-title">{t("settings.inputLanguages.title")}</h2>
  <p class="text-secondary">{t("settings.inputLanguages.intro")}</p>

  <div class="group">
    <ul class="list" aria-labelledby="input-languages-title">
      {#each chosen as language (language.code)}
        <li class="row">
          <span lang={language.code}>{language.name}</span>
          <button
            class="button"
            type="button"
            disabled={onlyOne}
            aria-label={t("settings.inputLanguages.removeNamed", { name: language.name })}
            onclick={() => remove(language.code)}
          >
            {t("settings.inputLanguages.remove")}
          </button>
        </li>
      {/each}
    </ul>
    {#if onlyOne}
      <p class="field__hint">{t("settings.inputLanguages.lastHint")}</p>
    {/if}

    <form
      class="add"
      onsubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <div class="field">
        <label class="field__label" for="add-language">{t("settings.inputLanguages.addLabel")}</label>
        <select id="add-language" bind:value={toAdd} disabled={addable.length === 0}>
          {#each addable as language (language.code)}
            <option value={language.code}>{language.name}</option>
          {/each}
        </select>
      </div>
      <button class="button" type="submit" disabled={!toAdd}>{t("settings.inputLanguages.add")}</button>
    </form>
  </div>
</section>

<style>
  .languages {
    display: grid;
    gap: var(--space-3);
  }

  .group {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  .list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-2) 0;
  }

  .row + .row {
    border-top: var(--border-width) solid var(--separator);
  }

  .add {
    display: flex;
    align-items: end;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: var(--border-width) solid var(--separator);
  }

  select {
    min-width: 16rem;
  }
</style>
