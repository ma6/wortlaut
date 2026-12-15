<script lang="ts">
  // A transcript made elsewhere (#18): what was recognised, the profile and
  // the roles, then save. Names are changed later in the editor.
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatNumber, formatTimestamp } from "$lib/format";
  import { textImport, sourceLabel } from "$lib/import/textimport.svelte";
  import { profileStore } from "$lib/profiles/store.svelte";
  import { ROLES, type Role } from "$lib/export/people";
  import { languageOptions } from "$lib/languages";
  import { settings } from "$lib/settings.svelte";

  interface Props {
    /** Saved: opens in the editor, maybe with the pseudonym review. */
    onsaved: (path: string, pseudonymize: boolean) => void;
    oncancel: () => void;
  }

  let { onsaved, oncancel }: Props = $props();

  const phase = $derived(textImport.phase);
  const PREVIEW = 6;

  const languages = $derived(
    languageOptions(
      textImport.language && !settings.inputLanguages.includes(textImport.language)
        ? [...settings.inputLanguages, textImport.language]
        : settings.inputLanguages,
      i18n.locale,
    ),
  );

  async function save() {
    const saved = await textImport.save();
    if (saved) onsaved(saved.path, saved.pseudonymize);
  }

  function nameOf(speaker: number | null): string {
    if (phase.name !== "ready" || speaker === null) return "";
    return phase.people.find((p) => p.speaker === speaker)?.name ?? "";
  }
</script>

<section class="text-import" aria-labelledby="text-import-title" aria-busy={phase.name === "reading"}>
  {#if phase.name === "reading"}
    <div class="center">
      <h1 id="text-import-title">{t("textImport.reading")}</h1>
      {#if phase.source}<p class="mono selectable">{sourceLabel(phase.source)}</p>{/if}
    </div>
  {:else if phase.name === "error"}
    <div class="center">
      <div class="notice notice--error" role="alert">
        <h1 id="text-import-title" class="notice__title">{t("textImport.error.title")}</h1>
        <p class="mono selectable">{sourceLabel(phase.path)}</p>
        <p>{phase.message}</p>
      </div>
      <button class="button" type="button" onclick={oncancel}>{t("textImport.back")}</button>
    </div>
  {:else if phase.name === "ready"}
    {@const parsed = phase.parsed}
    <div class="result">
      <header class="result__header">
        <div>
          <h1 id="text-import-title">{t("textImport.title")}</h1>
          <p class="text-secondary">{t("textImport.hint")}</p>
        </div>
        <div class="actions">
          <button class="button" type="button" onclick={oncancel}>{t("textImport.cancel")}</button>
          <button class="button button--primary" type="button" disabled={phase.saving} onclick={save}>
            {t("textImport.save")}
          </button>
        </div>
      </header>
      {#if phase.error}
        <div class="notice notice--error" role="alert"><p>{phase.error}</p></div>
      {/if}

      <dl class="facts">
        <dt>{t("textImport.source")}</dt>
        <dd class="mono selectable">{sourceLabel(phase.path)}</dd>
        <dt>{t("textImport.format")}</dt>
        <dd>{t(`textImport.formats.${parsed.format}`)}</dd>
        <dt>{t("textImport.timing")}</dt>
        <dd>{t(`textImport.timings.${parsed.timing}`)}</dd>
        {#if parsed.title}
          <dt>{t("textImport.titleFound")}</dt>
          <dd class="selectable">{parsed.title}</dd>
        {/if}
        {#if parsed.durationSeconds}
          <dt>{t("transcribe.done.duration")}</dt>
          <dd class="mono">{formatTimestamp(parsed.durationSeconds)}</dd>
        {/if}
        <dt>{t("textImport.turns")}</dt>
        <dd>{formatNumber(parsed.turns.length, i18n.locale)}</dd>
      </dl>

      <div class="choices">
        <div class="field">
          <label class="field__label" for="text-import-profile">{t("profiles.label")}</label>
          <select
            id="text-import-profile"
            aria-describedby="text-import-profile-hint"
            value={textImport.profile?.id}
            onchange={(e) => textImport.chooseProfile(e.currentTarget.value)}
          >
            {#each profileStore.list as profile (profile.id)}
              <option value={profile.id}>{profile.name}</option>
            {/each}
          </select>
          <p id="text-import-profile-hint" class="field__hint">{t("textImport.profileHint")}</p>
        </div>
        <div class="field">
          <label class="field__label" for="text-import-language">{t("textImport.language")}</label>
          <select
            id="text-import-language"
            aria-describedby="text-import-language-hint"
            value={textImport.language ?? ""}
            onchange={(e) => textImport.setLanguage(e.currentTarget.value || null)}
          >
            <option value="">{t("textImport.languageUnknown")}</option>
            {#each languages as option (option.code)}
              <option value={option.code}>{option.name}</option>
            {/each}
          </select>
          <p id="text-import-language-hint" class="field__hint">{t("textImport.languageHint")}</p>
        </div>
      </div>

      {#if phase.people.length > 0}
        <section class="people" aria-labelledby="text-import-people">
          <h2 id="text-import-people" class="text-heading">{t("people.title")}</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("people.name")}</th>
                <th scope="col">{t("people.role")}</th>
              </tr>
            </thead>
            <tbody>
              {#each phase.people as person (person.speaker)}
                <tr>
                  <th scope="row" class="selectable">{person.name}</th>
                  <td>
                    <select
                      aria-label={t("people.roleOf", { name: person.name })}
                      value={person.role ?? ""}
                      onchange={(e) => textImport.setRole(person.speaker, (e.currentTarget.value || null) as Role | null)}
                    >
                      {#each ROLES as role (role)}
                        <option value={role}>{t(`people.roles.${role}`)}</option>
                      {/each}
                      <option value="">{t("people.roles.none")}</option>
                    </select>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
      {:else}
        <p class="text-secondary">{t("textImport.noPeople")}</p>
      {/if}

      <h2 class="text-heading">{t("textImport.preview")}</h2>
      <ol class="turns selectable" lang={textImport.language ?? undefined}>
        {#each phase.merged.turns.slice(0, PREVIEW) as turn, i (i)}
          <li>
            <p class="turn__head">
              {#if turn.speaker !== null}<strong>{nameOf(turn.speaker)}</strong>{/if}
              {#if parsed.timing !== "none"}
                <span class="mono text-secondary">{formatTimestamp(turn.start)}</span>
              {/if}
            </p>
            <p>{turn.text}</p>
          </li>
        {/each}
      </ol>
      {#if phase.merged.turns.length > PREVIEW}
        <p class="text-secondary">
          {t("textImport.more", { count: phase.merged.turns.length - PREVIEW })}
        </p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .text-import {
    flex: 1;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }

  .center {
    display: grid;
    place-content: safe center;
    justify-items: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }

  .result {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-6);
    overflow-y: auto;
    min-height: 0;
  }

  .result__header {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  :global([data-platform="windows"]) .actions {
    flex-direction: row-reverse;
  }

  .notice {
    display: grid;
    gap: var(--space-2);
    max-width: 48ch;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
    text-align: left;
  }

  .notice__title {
    font-size: var(--font-size-md);
    color: var(--status-error);
  }

  .facts {
    display: grid;
    grid-template-columns: auto auto;
    justify-self: start;
    gap: var(--space-1) var(--space-4);
  }

  .facts dt {
    color: var(--text-secondary);
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  .choices .field {
    width: min(20rem, 100%);
  }

  .choices select {
    width: 100%;
  }

  .people {
    display: grid;
    gap: var(--space-2);
    max-width: var(--measure);
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    padding: var(--space-1) var(--space-2) var(--space-1) 0;
    text-align: left;
    vertical-align: middle;
  }

  thead th {
    font-weight: var(--font-weight-regular);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  tbody th {
    font-weight: var(--font-weight-semibold);
  }

  .text-heading {
    font-size: var(--font-size-md);
  }

  .turns {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    max-width: var(--measure);
  }

  .turns li {
    display: grid;
    gap: var(--space-1);
  }

  .turn__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }
</style>
