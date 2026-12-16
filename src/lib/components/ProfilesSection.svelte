<script lang="ts">
  // Settings › Profiles (#13): edit, rename, duplicate, choose the default and
  // delete option profiles. Every change is saved at once. "Standard" is
  // built in and only shown (#67).
  import { onMount } from "svelte";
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
    type ProfileOptions,
  } from "$lib/profiles/profiles";
  import OptionsForm from "./OptionsForm.svelte";

  let selectedId = $state(STANDARD_ID);
  onMount(() => {
    void profileStore.load().then(() => (selectedId = profileStore.preferred.id));
  });

  const profile = $derived(profileStore.get(selectedId) ?? profileStore.list[0]);
  const fixed = $derived(profile?.id === STANDARD_ID);
  const isDefault = $derived(profile?.id === (profileStore.get(settings.defaultProfile)?.id ?? STANDARD_ID));
  const languages = $derived(
    profile
      ? languageOptions(
          profile.options.language === AUTO_LANGUAGE || settings.inputLanguages.includes(profile.options.language)
            ? settings.inputLanguages
            : [...settings.inputLanguages, profile.options.language],
          i18n.locale,
        )
      : [],
  );
  /** One role row per expected person, at least two. */
  const roleRows = $derived(
    profile ? Math.max(profile.options.speakers ?? 2, profile.options.roles.length, 2) : 0,
  );

  function change(options: Partial<ProfileOptions>) {
    if (profile) void profileStore.update(profile.id, { options });
  }

  function rename(name: string) {
    if (!profile) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === profile.name) return;
    void profileStore.update(profile.id, { name: profileStore.freeName(trimmed, profile.id) });
  }

  function setRole(index: number, role: Role | null) {
    if (!profile) return;
    const roles = Array.from({ length: Math.max(index + 1, profile.options.roles.length) }, (_, i) =>
      i < profile.options.roles.length ? profile.options.roles[i] : "participant",
    ) as (Role | null)[];
    roles[index] = role;
    change({ roles });
  }

  async function duplicate() {
    if (!profile) return;
    const copy = await profileStore.duplicate(profile.id);
    if (copy) {
      selectedId = copy.id;
      announce(t("profiles.created", { name: copy.name }));
    }
  }

  async function remove() {
    if (!profile || profile.id === STANDARD_ID) return;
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
    await profileStore.remove(id);
    selectedId = profileStore.preferred.id;
    announce(t("profiles.deleted", { name }));
  }
</script>

<section class="profiles" aria-labelledby="profiles-title">
  <h2 id="profiles-title">{t("profiles.title")}</h2>
  <p class="text-secondary">{t("profiles.intro")}</p>

  {#if profile}
    <div class="group">
      <div class="head">
        <div class="field">
          <label class="field__label" for="profile-select">{t("profiles.label")}</label>
          <select id="profile-select" bind:value={selectedId}>
            {#each profileStore.list as p (p.id)}
              <option value={p.id}>
                {p.id === (profileStore.get(settings.defaultProfile)?.id ?? STANDARD_ID)
                  ? t("profiles.isDefault", { name: p.name })
                  : p.name}
              </option>
            {/each}
          </select>
        </div>
        <div class="actions">
          <button class="button" type="button" onclick={duplicate}>{t("profiles.duplicate")}</button>
          <button
            class="button"
            type="button"
            disabled={isDefault}
            onclick={() => {
              void profileStore.setDefault(profile.id);
              announce(t("profiles.defaultSet", { name: profile.name }));
            }}
          >
            {t("profiles.makeDefault")}
          </button>
          {#if profile.id !== STANDARD_ID}
            <button class="button" type="button" onclick={remove}>{t("profiles.delete")}</button>
          {/if}
        </div>
      </div>
      {#if profile.id === STANDARD_ID}
        <p class="field__hint">{t("profiles.standardHint")}</p>
      {/if}

      {#key profile.id}
        <fieldset class="fields" disabled={fixed}>
        <div class="field">
          <label class="field__label" for="profile-name">{t("profiles.nameLabel")}</label>
          <input
            id="profile-name"
            type="text"
            maxlength="80"
            value={profile.name}
            onchange={(e) => rename(e.currentTarget.value)}
          />
        </div>

        <div class="columns">
          <div class="field">
            <label class="field__label" for="profile-language">{t("transcribe.language.label")}</label>
            <select
              id="profile-language"
              value={profile.options.language}
              onchange={(e) => change({ language: e.currentTarget.value })}
            >
              <option value={AUTO_LANGUAGE}>{t("transcribe.language.auto")}</option>
              {#each languages as language (language.code)}
                <option value={language.code}>{language.name}</option>
              {/each}
            </select>
          </div>
          <div class="field">
            <label class="field__label" for="profile-model">{t("transcribe.model")}</label>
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
          <div class="field">
            <label class="field__label" for="profile-speakers">{t("transcribe.speakers.label")}</label>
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

        <fieldset class="field">
          <legend class="field__label">{t("profiles.roles")}</legend>
          <p class="field__hint">{t("profiles.rolesHint")}</p>
          <div class="roles">
            {#each { length: roleRows } as _, i (i)}
              {@const person = t("transcribe.speakers.person", { number: i + 1 })}
              <label for="profile-role-{i}">{person}</label>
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
            {/each}
          </div>
        </fieldset>

        <div class="columns">
          <div class="field">
            <label class="field__label" for="profile-study">{t("interview.study")}</label>
            <input
              id="profile-study"
              type="text"
              placeholder={t("interview.studyPlaceholder")}
              value={profile.options.study}
              onchange={(e) => change({ study: e.currentTarget.value.trim() })}
            />
          </div>
          <div class="field">
            <label class="field__label" for="profile-moderator">{t("interview.moderator")}</label>
            <input
              id="profile-moderator"
              type="text"
              placeholder={t("interview.moderatorPlaceholder")}
              value={profile.options.moderator}
              onchange={(e) => change({ moderator: e.currentTarget.value.trim() })}
            />
          </div>
        </div>

        <OptionsForm id="profile-options" options={profile.options} onchange={change} />
        </fieldset>
      {/key}
    </div>
  {/if}
</section>

<style>
  .profiles {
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

  .fields {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: var(--space-3);
  }

  .roles {
    display: grid;
    grid-template-columns: auto minmax(10rem, 16rem);
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
</style>
