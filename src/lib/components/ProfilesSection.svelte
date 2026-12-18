<script lang="ts">
  // Settings › Profiles (#13, #80), built like Settings › Connections
  // (`DrillDown`): the profiles as rows, a click opens one in the same place.
  import { onMount } from "svelte";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { announce } from "$lib/announcer.svelte";
  import { languageOptions } from "$lib/languages";
  import { entryName } from "$lib/models/models";
  import { profileStore } from "$lib/profiles/store.svelte";
  import { AUTO_LANGUAGE, STANDARD_ID, type Profile } from "$lib/profiles/profiles";
  import ProfilePage from "./profiles/ProfilePage.svelte";
  import DrillDown from "./settings/DrillDown.svelte";

  let openId = $state<string | null>(null);
  let direction = $state<"forward" | "back" | null>(null);
  let listHeading: HTMLHeadingElement | undefined = $state();
  const profile = $derived(openId ? (profileStore.get(openId) ?? null) : null);

  onMount(() => void profileStore.load());

  function open(id: string): void {
    direction = "forward";
    openId = id;
  }

  function back(): void {
    direction = "back";
    openId = null;
    queueMicrotask(() => listHeading?.focus());
  }

  async function create(): Promise<void> {
    const standard = profileStore.get(STANDARD_ID) ?? profileStore.preferred;
    const made = await profileStore.create(t("profiles.unnamed"), standard.options);
    announce(t("profiles.created", { name: made.name }));
    open(made.id);
  }

  /** "Deutsch · Large v3" */
  function summary(p: Profile): string {
    const language =
      p.options.language === AUTO_LANGUAGE
        ? t("transcribe.language.auto")
        : (languageOptions([p.options.language], i18n.locale)[0]?.name ?? p.options.language);
    return `${language} · ${entryName(p.options.model, i18n.locale)}`;
  }
</script>

<DrillDown key={openId ?? "list"} {direction} atRoot={openId === null} onback={back} label="profiles-title">
  {#if profile}
    <ProfilePage {profile} onback={back} onopen={open} />
  {:else}
    <h2 id="profiles-title" bind:this={listHeading} tabindex="-1">{t("profiles.title")}</h2>
    <p class="text-secondary">{t("profiles.intro")}</p>

    <ul class="rows" aria-label={t("profiles.title")}>
      {#each profileStore.list as p (p.id)}
        {@const preselected = p.id === profileStore.preferred.id}
        <li>
          <button class="row row--link" type="button" onclick={() => open(p.id)}>
            <span class="row__label">{p.name}</span>
            <span class="row__meta">
              {[
                preselected ? t("profiles.preselected") : "",
                p.id === STANDARD_ID ? t("profiles.builtIn") : summary(p),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span class="chevron" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
    <button class="button start" type="button" onclick={() => void create()}>{t("profiles.new")}</button>
  {/if}
</DrillDown>
