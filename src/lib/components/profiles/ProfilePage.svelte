<script lang="ts">
  // One profile (#13, #80): name, language, model, people and roles, the
  // interview details and the transcription options. Every change is saved
  // at once. "Standard" is built in and only shown (#67).
  import { ask } from "@tauri-apps/plugin-dialog";
  import { isTauri } from "@tauri-apps/api/core";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { announce } from "$lib/announcer.svelte";
  import { formatNumber } from "$lib/format";
  import { languageOptions } from "$lib/languages";
  import { entryName } from "$lib/models/models";
  import { ROLES, type Role } from "$lib/export/people";
  import { settings } from "$lib/settings.svelte";
  import { profileStore } from "$lib/profiles/store.svelte";
  import {
    AUTO_LANGUAGE,
    SPEAKER_COUNTS,
    STANDARD_ID,
    WHISPER_MODELS,
    type Profile,
    type ProfileOptions,
  } from "$lib/profiles/profiles";
  import OptionsForm from "../OptionsForm.svelte";
  import PageHeader from "../settings/PageHeader.svelte";

  let {
    profile,
    onback,
    onopen,
  }: { profile: Profile; onback: () => void; onopen: (id: string) => void } = $props();

  const fixed = $derived(profile.id === STANDARD_ID);
  const isDefault = $derived(profile.id === profileStore.preferred.id);
  const languages = $derived(
    languageOptions(
      profile.options.language === AUTO_LANGUAGE || settings.inputLanguages.includes(profile.options.language)
        ? settings.inputLanguages
        : [...settings.inputLanguages, profile.options.language],
      i18n.locale,
    ),
  );
  /** One role row per expected person, at least two. */
  const roleRows = $derived(Math.max(profile.options.speakers ?? 2, profile.options.roles.length, 2));

  function change(options: Partial<ProfileOptions>): void {
    void profileStore.update(profile.id, { options });
  }

  function rename(name: string): void {
    const trimmed = name.trim();
    if (!trimmed || trimmed === profile.name) return;
    void profileStore.update(profile.id, { name: profileStore.freeName(trimmed, profile.id) });
  }

  function setRole(index: number, role: Role | null): void {
    const roles = Array.from({ length: Math.max(index + 1, profile.options.roles.length) }, (_, i) =>
      i < profile.options.roles.length ? profile.options.roles[i] : "participant",
    ) as (Role | null)[];
    roles[index] = role;
    change({ roles });
  }

  async function makeDefault(): Promise<void> {
    await profileStore.setDefault(profile.id);
    announce(t("profiles.defaultSet", { name: profile.name }));
  }

  async function duplicate(): Promise<void> {
    const copy = await profileStore.duplicate(profile.id);
    if (copy) {
      announce(t("profiles.created", { name: copy.name }));
      onopen(copy.id);
    }
  }

  async function remove(): Promise<void> {
    if (fixed) return;
    const { id, name } = profile;
    const ok = isTauri()
      ? await ask(t("profiles.confirmDelete.message"), {
          title: t("profiles.confirmDelete.title", { name }),
          kind: "warning",
          okLabel: t("profiles.confirmDelete.confirm", { name }),
          cancelLabel: t("profiles.confirmDelete.cancel"),
        })
      : true;
    if (!ok) return;
    onback();
    await profileStore.remove(id);
    announce(t("profiles.deleted", { name }));
  }
</script>

<PageHeader back={t("profiles.title")} title={profile.name} {onback}>
  {#snippet aside()}
    {#if isDefault}
      <span class="text-secondary small">{t("profiles.preselectedLong")}</span>
    {:else}
      <button class="button" type="button" onclick={() => void makeDefault()}>{t("profiles.makeDefault")}</button>
    {/if}
  {/snippet}
</PageHeader>
{#if fixed}<p class="field__hint">{t("profiles.standardHint")}</p>{/if}

<fieldset class="fields" disabled={fixed}>
  <div class="rows">
    <div class="row">
      <label for="profile-name">{t("profiles.nameLabel")}</label>
      <input id="profile-name" type="text" maxlength="80" value={profile.name} onchange={(e) => rename(e.currentTarget.value)} />
    </div>
    <div class="row">
      <label for="profile-language">{t("transcribe.language.label")}</label>
      <select id="profile-language" value={profile.options.language} onchange={(e) => change({ language: e.currentTarget.value })}>
        <option value={AUTO_LANGUAGE}>{t("transcribe.language.auto")}</option>
        {#each languages as language (language.code)}
          <option value={language.code}>{language.name}</option>
        {/each}
      </select>
    </div>
    <div class="row">
      <label for="profile-model">{t("transcribe.model")}</label>
      <select
        id="profile-model"
        value={profile.options.model}
        onchange={(e) => change({ model: e.currentTarget.value as ProfileOptions["model"] })}
      >
        {#each WHISPER_MODELS as key (key)}
          <option value={key}>{entryName(key, i18n.locale)}</option>
        {/each}
      </select>
    </div>
    <div class="row">
      <label for="profile-speakers">{t("transcribe.speakers.label")}</label>
      <select
        id="profile-speakers"
        value={profile.options.speakers === null ? "unknown" : String(profile.options.speakers)}
        onchange={(e) => {
          const v = e.currentTarget.value;
          change({ speakers: v === "unknown" ? null : Number(v) });
        }}
      >
        <option value="unknown">{t("transcribe.speakers.unknown")}</option>
        {#each SPEAKER_COUNTS as n (n)}
          <option value={String(n)}>{formatNumber(n, i18n.locale)}</option>
        {/each}
      </select>
    </div>
  </div>

  <h3 id="profile-roles">{t("profiles.roles")}</h3>
  <p class="field__hint">{t("profiles.rolesHint")}</p>
  <div class="rows" role="group" aria-labelledby="profile-roles">
    {#each { length: roleRows } as _, i (i)}
      <div class="row">
        <label for="profile-role-{i}">{t("transcribe.speakers.person", { number: i + 1 })}</label>
        <select
          id="profile-role-{i}"
          value={(i < profile.options.roles.length ? profile.options.roles[i] : "participant") ?? "none"}
          onchange={(e) => {
            const v = e.currentTarget.value;
            setRole(i, v === "none" ? null : (v as Role));
          }}
        >
          {#each ROLES as role (role)}
            <option value={role}>{t(`people.roles.${role}`)}</option>
          {/each}
          <option value="none">{t("people.roles.none")}</option>
        </select>
      </div>
    {/each}
  </div>

  <h3>{t("profiles.interview")}</h3>
  <div class="rows">
    <div class="row">
      <label for="profile-study">{t("interview.study")}</label>
      <input
        id="profile-study"
        type="text"
        placeholder={t("interview.studyPlaceholder")}
        value={profile.options.study}
        onchange={(e) => change({ study: e.currentTarget.value.trim() })}
      />
    </div>
    <div class="row">
      <label for="profile-moderator">{t("interview.moderator")}</label>
      <input
        id="profile-moderator"
        type="text"
        placeholder={t("interview.moderatorPlaceholder")}
        value={profile.options.moderator}
        onchange={(e) => change({ moderator: e.currentTarget.value.trim() })}
      />
    </div>
  </div>

  <h3>{t("profiles.transcription")}</h3>
  <div class="options">
    <OptionsForm id="profile-options" options={profile.options} onchange={change} />
  </div>
</fieldset>

<div class="footer">
  <button class="button" type="button" onclick={() => void duplicate()}>{t("profiles.duplicate")}</button>
  {#if !fixed}
    <button class="button delete" type="button" onclick={() => void remove()}>{t("profiles.deleteButton")}</button>
  {/if}
</div>

<style>
  .small {
    font-size: var(--font-size-sm);
  }

  .fields {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .options {
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  .footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-4);
  }

  .delete {
    color: var(--status-error);
  }
</style>
