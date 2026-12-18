<script lang="ts">
  // Adding a target to a Confluence connection (#76, #77): a space, and if
  // wanted a page in it that the transcripts go below.
  import { onMount } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { connections, type Page, type Space } from "$lib/export/remote/connections.svelte";
  import type { ConfluenceConnection, Target } from "$lib/export/remote/targets";

  let {
    connection,
    cancelLabel,
    ondone,
    oncancel,
  }: { connection: ConfluenceConnection; cancelLabel: string; ondone: (target: Target) => void; oncancel: () => void } =
    $props();

  let spaces = $state<Space[] | null>(null);
  let spaceKey = $state("");
  let query = $state("");
  let pages = $state<Page[]>([]);
  let parent = $state("");
  let busy = $state(false);
  let searching = $state(false);
  let error = $state<string | null>(null);
  const id = $derived(connection.id);
  const space = $derived(spaces?.find((s) => s.key === spaceKey) ?? null);

  onMount(() => {
    connections.spaces(connection).then(
      (list) => {
        spaces = list;
        spaceKey = list[0]?.key ?? "";
        void search();
      },
      (e: Error) => (error = e.message),
    );
  });

  /** The newest request wins; slower answers to older ones are dropped. */
  let asked = 0;
  async function search(): Promise<void> {
    if (!spaceKey) return;
    const mine = ++asked;
    searching = true;
    try {
      const found = await connections.confluencePages(connection, spaceKey, query);
      if (mine !== asked) return;
      pages = found;
      if (parent && !found.some((p) => p.id === parent)) parent = "";
      error = null;
    } catch (e) {
      if (mine === asked) error = (e as Error).message;
    } finally {
      if (mine === asked) searching = false;
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  function oninput(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void search(), 300);
  }

  function onspace(): void {
    parent = "";
    query = "";
    pages = [];
    void search();
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || !space) return;
    busy = true;
    error = null;
    try {
      ondone(await connections.addSpace(connection, space, pages.find((p) => p.id === parent) ?? null));
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<form class="form" onsubmit={submit}>
  <div class="field">
    <label class="field__label" for="space-{id}">{t("connections.targets.space")}</label>
    <select id="space-{id}" bind:value={spaceKey} onchange={onspace} disabled={!spaces || spaces.length === 0}>
      {#if !spaces}<option value="">{t("connections.targets.loadingSpaces")}</option>{/if}
      {#each spaces ?? [] as s (s.key)}
        <option value={s.key}>{s.name} ({s.key})</option>
      {/each}
    </select>
    {#if spaces && spaces.length === 0}<p class="field__hint">{t("connections.targets.noSpaces")}</p>{/if}
  </div>

  {#if space}
    <div class="field">
      <label class="field__label" for="parent-search-{id}">{t("connections.targets.searchPage")}</label>
      <input id="parent-search-{id}" type="search" spellcheck="false" bind:value={query} {oninput} />
    </div>
    <div class="field">
      <label class="field__label" for="parent-{id}">{t("connections.targets.place")}</label>
      <select id="parent-{id}" bind:value={parent} aria-describedby="parent-hint-{id}">
        <option value="">{t("connections.targets.topOfSpace")}</option>
        {#each pages as p (p.id)}
          <option value={p.id}>{p.title || p.id}</option>
        {/each}
      </select>
      <p class="field__hint" id="parent-hint-{id}" aria-live="polite">
        {searching ? t("connections.targets.searching") : t("connections.targets.parentHint")}
      </p>
    </div>
  {/if}

  {#if error}<p role="alert" class="error">{error}</p>{/if}

  <div class="actions">
    <button class="button" type="button" disabled={busy} onclick={oncancel}>{cancelLabel}</button>
    <button class="button button--primary" type="submit" disabled={busy || !space}>
      {t("connections.targets.addButton")}
    </button>
  </div>
</form>

<style>
  .form {
    display: grid;
    gap: var(--space-3);
  }

  input,
  select {
    width: 100%;
  }
</style>
