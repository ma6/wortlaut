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

<section class="pane" aria-labelledby="input-languages-title">
  <h2 id="input-languages-title">{t("settings.inputLanguages.title")}</h2>
  <p class="text-secondary">{t("settings.inputLanguages.intro")}</p>

  <div class="rows-group">
    <ul class="rows" aria-labelledby="input-languages-title">
      {#each chosen as language (language.code)}
        <li class="row">
          <span class="row__label" lang={language.code}>{language.name}</span>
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
      <li>
        <form
          class="row"
          onsubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label for="add-language">{t("settings.inputLanguages.addLabel")}</label>
          <select id="add-language" bind:value={toAdd} disabled={addable.length === 0}>
            {#each addable as language (language.code)}
              <option value={language.code}>{language.name}</option>
            {/each}
          </select>
          <button class="button" type="submit" disabled={!toAdd}>{t("settings.inputLanguages.add")}</button>
        </form>
      </li>
    </ul>
    {#if onlyOne}
      <p class="rows__note">{t("settings.inputLanguages.lastHint")}</p>
    {/if}
  </div>
</section>
