<script lang="ts">
  // Profile choice before transcribing (#13): take a profile, see what was
  // changed for this recording, write it back or keep it as a new profile.
  import { tick } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { announce } from "$lib/announcer.svelte";
  import { importer } from "$lib/import/importer.svelte";
  import { profileStore } from "$lib/profiles/store.svelte";
  import { STANDARD_ID } from "$lib/profiles/profiles";

  const changed = $derived(importer.changed);
  const current = $derived(importer.profile);
  const stored = $derived(current ? profileStore.get(current.id) : undefined);
  /** "Standard" is fixed (#67): changes go into a new profile. */
  const updatable = $derived(stored !== undefined && stored.id !== STANDARD_ID);

  let naming = $state(false);
  let name = $state("");
  let nameInput: HTMLInputElement | undefined = $state();

  function choose(id: string) {
    const profile = profileStore.get(id);
    if (profile) importer.applyProfile(profile);
  }

  async function startNaming() {
    name = "";
    naming = true;
    await tick();
    nameInput?.focus();
  }

  async function saveNew(event: SubmitEvent) {
    event.preventDefault();
    const profile = await importer.saveAsProfile(name);
    naming = false;
    if (profile) announce(t("profiles.created", { name: profile.name }));
  }

  async function update() {
    await importer.updateProfile();
    if (current) announce(t("profiles.updated", { name: current.name }));
  }
</script>

<div class="field profile">
  <label class="field__label" for="import-profile">{t("profiles.label")}</label>
  <select
    id="import-profile"
    aria-describedby="import-profile-hint"
    value={current?.id}
    onchange={(e) => choose(e.currentTarget.value)}
  >
    {#each profileStore.list as profile (profile.id)}
      <option value={profile.id}>{profile.name}</option>
    {/each}
    {#if current && !stored}
      <option value={current.id}>{current.name}</option>
    {/if}
  </select>
  <p id="import-profile-hint" class="field__hint" aria-live="polite">
    {changed.size > 0 ? t("profiles.changedHint", { count: changed.size }) : t("profiles.hint")}
  </p>
  {#if naming}
    <form class="profile__name" onsubmit={saveNew}>
      <label class="visually-hidden" for="new-profile-name">{t("profiles.nameLabel")}</label>
      <input
        id="new-profile-name"
        type="text"
        maxlength="80"
        placeholder={t("profiles.nameLabel")}
        bind:this={nameInput}
        bind:value={name}
        onkeydown={(e) => {
          if (e.key === "Escape") naming = false;
        }}
      />
      <button class="button" type="submit" disabled={name.trim() === ""}>{t("profiles.create")}</button>
      <button class="button" type="button" onclick={() => (naming = false)}>{t("profiles.cancel")}</button>
    </form>
  {:else}
    <div class="profile__actions">
      {#if changed.size > 0 && updatable}
        <button class="button" type="button" onclick={update}>{t("profiles.update")}</button>
      {/if}
      <button class="button" type="button" onclick={startNaming}>{t("profiles.saveAs")}</button>
    </div>
  {/if}
</div>

<style>
  .profile {
    width: min(24rem, 80vw);
    text-align: left;
  }

  .profile__actions,
  .profile__name {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .profile__name input {
    flex: 1;
    min-width: 10rem;
  }
</style>
