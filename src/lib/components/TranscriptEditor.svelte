<script lang="ts">
  // A saved transcript: metadata as a form above, the text below. Changes
  // are saved on their own; the .md file stays what counts.
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { settings } from "$lib/settings.svelte";
  import { formatPercent } from "$lib/format";
  import { fileName, languageName } from "$lib/import/text";
  import { entryName } from "$lib/models/models";
  import { detectPlatform } from "$lib/platform";
  import { ROLES, type Role } from "$lib/export/people";
  import type { DocumentSession } from "$lib/document/session.svelte";
  import MarkdownEditor from "./MarkdownEditor.svelte";
  import InterviewForm from "./InterviewForm.svelte";
  import NameHint from "./NameHint.svelte";
  import { isPlaceholderName } from "$lib/names/turns";
  import type { NameSuggestion } from "$lib/names/detect";

  let { session, onpseudonymise }: { session: DocumentSession; onpseudonymise: () => void } = $props();

  let text: MarkdownEditor | undefined = $state();
  $effect(() => {
    if (text) session.attach(text);
  });

  const platform = detectPlatform();
  const revealLabel = $derived(
    t(`export.reveal.${platform === "windows" || platform === "macos" ? platform : "other"}`),
  );

  const status = $derived(
    session.removed || session.conflict
      ? t("editor.status.paused")
      : session.saveState === "failed"
        ? t("editor.status.failed")
        : session.saveState === "saved"
          ? t("editor.status.saved")
          : t("editor.status.saving"),
  );

  /** For people still called "Person n", unless someone has the name already. */
  function suggestionFor(index: number, name: string): NameSuggestion | undefined {
    if (!isPlaceholderName(name)) return undefined;
    const s = session.nameSuggestions.get(index);
    if (!s || session.meta.speakers.some((p) => p.name === s.name)) return undefined;
    return s;
  }

  function modelName(id: string): string {
    const name = entryName(id, i18n.locale);
    return name.startsWith("models.") ? id : name;
  }
</script>

<article class="doc" aria-labelledby="doc-title">
  <header class="doc__header">
    <div class="doc__title">
      <h1 id="doc-title" class="visually-hidden">{session.meta.title || fileName(session.path)}</h1>
      <label class="field__label" for="doc-title-input">{t("editor.title")}</label>
      <div class="title-row">
        <input
          id="doc-title-input"
          class="title-input"
          type="text"
          autocomplete="off"
          value={session.meta.title}
          onchange={(e) => session.setTitle(e.currentTarget.value)}
        />
        <div class="actions">
          <button class="button" type="button" onclick={onpseudonymise}>{t("pseudonym.open")}</button>
          <button class="button" type="button" onclick={() => revealItemInDir(session.path)}>{revealLabel}</button>
        </div>
      </div>
      <p class="text-secondary small">
        <span class="mono selectable">{fileName(session.path)}</span>
        · <span aria-live="polite">{status}</span>
      </p>
    </div>
  </header>

  {#if session.conflict}
    <div class="notice" role="alert">
      <p><strong>{t("editor.conflict.title")}</strong> {t("editor.conflict.text")}</p>
      <div class="actions">
        <button class="button" type="button" onclick={() => session.takeFile()}>{t("editor.conflict.takeFile")}</button>
        <button class="button" type="button" onclick={() => session.keepMine()}>{t("editor.conflict.keepMine")}</button>
      </div>
    </div>
  {/if}

  {#if session.removed}
    <div class="notice" role="alert">
      <p><strong>{t("editor.removed.title")}</strong> {t("editor.removed.text")}</p>
      <div class="actions">
        <button class="button" type="button" onclick={() => session.saveAgain()}>{t("editor.removed.saveAgain")}</button>
        <button class="button" type="button" onclick={() => session.saveAs()}>{t("editor.removed.saveAs")}</button>
      </div>
    </div>
  {/if}

  {#if session.saveError}
    <div class="notice notice--error" role="alert"><p>{session.saveError}</p></div>
  {/if}

  <dl class="facts">
    {#if session.meta.source}
      <dt>{t("editor.source")}</dt>
      <dd class="mono selectable">{session.meta.source}</dd>
    {/if}
    {#if session.meta.duration}
      <dt>{t("transcribe.done.duration")}</dt>
      <dd class="mono">{session.meta.duration}</dd>
    {/if}
    {#if session.meta.language}
      <dt>{t("transcribe.done.language")}</dt>
      <dd>{languageName(session.meta.language, i18n.locale)}</dd>
    {/if}
    {#if session.meta.model}
      <dt>{t("transcribe.model")}</dt>
      <dd>{modelName(session.meta.model)}</dd>
    {/if}
  </dl>

  <InterviewForm id="doc-interview" on="change" interview={session.meta} onchange={(c) => session.setInterview(c)} />

  {#if session.meta.speakers.length > 0}
    <section class="people" aria-labelledby="doc-people-title">
      <h2 id="doc-people-title">{t("people.title")}</h2>
      <p class="text-secondary small" id="doc-people-hint">{t("editor.peopleHint")}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("people.name")}</th>
            <th scope="col">{t("people.role")}</th>
            <th scope="col">{t("people.talkShare")}</th>
          </tr>
        </thead>
        <tbody>
          {#each session.meta.speakers as speaker, i (i + speaker.name)}
            <tr>
              <td>
                <input
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  aria-label={t("people.nameOf", { name: speaker.name })}
                  aria-describedby="doc-people-hint"
                  value={speaker.name}
                  onchange={(e) => {
                    const value = e.currentTarget.value;
                    if (!value.trim()) e.currentTarget.value = speaker.name;
                    session.rename(i, value);
                  }}
                />
                {#if suggestionFor(i, speaker.name)}
                  {@const suggestion = suggestionFor(i, speaker.name)!}
                  <NameHint {suggestion} who={speaker.name} ontake={(name) => session.rename(i, name)} />
                {/if}
              </td>
              <td>
                <select
                  aria-label={t("people.roleOf", { name: speaker.name })}
                  value={speaker.role ?? ""}
                  onchange={(e) => session.setRole(i, (e.currentTarget.value || null) as Role | null)}
                >
                  {#each ROLES as role (role)}
                    <option value={role}>{t(`people.roles.${role}`)}</option>
                  {/each}
                  <option value="">{t("people.roles.none")}</option>
                </select>
              </td>
              <td class="share">
                {speaker.talkShare !== null ? formatPercent(speaker.talkShare, i18n.locale) : ""}
                {#if speaker.talkTime}<span class="text-secondary mono">· {speaker.talkTime}</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}

  <section class="text" aria-labelledby="doc-text-title">
    <h2 id="doc-text-title">{t("editor.text")}</h2>
    {#key session}
      <div style:zoom={settings.transcriptZoom}>
      <MarkdownEditor
        bind:this={text}
        markdown={session.initialBody}
        lang={session.meta.language ?? undefined}
        label={t("editor.text")}
        onchange={(md) => session.onBodyChange(md)}
      />
      </div>
    {/key}
  </section>
</article>

<style>
  .doc {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    padding: var(--space-6);
    max-width: calc(var(--measure) + 2 * var(--space-6));
  }

  .doc__header {
    display: grid;
  }

  .doc__title {
    display: grid;
    gap: var(--space-1);
    flex: 1;
    min-width: 0;
  }

  /* Buttons sit on the line of the title field, not next to its label. */
  .title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }

  .title-input {
    flex: 1;
    min-width: 12rem;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .small {
    font-size: var(--font-size-sm);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .notice {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 8%, var(--surface));
  }

  .notice--error {
    border-color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
  }

  .actions {
    display: flex;
    gap: var(--space-2);
  }

  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-4);
    margin: 0;
  }

  .facts dt {
    color: var(--text-secondary);
  }

  .facts dd {
    margin: 0;
  }

  .people,
  .text {
    display: grid;
    gap: var(--space-2);
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    padding: var(--space-1) var(--space-2) var(--space-1) 0;
    text-align: left;
  }

  thead th {
    font-weight: var(--font-weight-regular);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  input,
  select {
    width: 100%;
  }

  .share {
    white-space: nowrap;
  }
</style>
