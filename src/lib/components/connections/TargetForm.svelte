<script lang="ts">
  // Adding a target to a Notion connection (#75, #79): a database Wortlaut
  // creates as a table on a shared page (Notion does not let internal
  // integrations create at the top of a workspace), or one that exists.
  import { onMount } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import {
    connections,
    databaseLabel,
    type Database,
    type Page,
  } from "$lib/export/remote/connections.svelte";
  import type { NotionConnection, Target } from "$lib/export/remote/targets";

  let {
    connection,
    cancelLabel,
    ondone,
    oncancel,
  }: { connection: NotionConnection; cancelLabel: string; ondone: (target: Target) => void; oncancel: () => void } = $props();

  let mode = $state<"create" | "existing">("create");
  let title = $state(t("connections.targets.dbTitleDefault"));
  let page = $state("");
  let pages = $state<Page[]>([]);
  let databases = $state<Database[] | null>(null);
  let chosen = $state("");
  let busy = $state(false);
  let loading = $state(false);
  let error = $state<string | null>(null);
  const id = $derived(connection.id);

  async function load(): Promise<void> {
    if (loading || busy) return;
    loading = true;
    error = null;
    try {
      [pages, databases] = await Promise.all([connections.pages(connection), connections.databases(connection)]);
      if (!pages.some((p) => p.id === page)) page = pages[0]?.id ?? "";
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void load();
    // Back from sharing a page in Notion: the list is up to date by itself.
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = null;
    try {
      if (mode === "create") {
        if (!page) return;
        ondone(await connections.createDatabase(connection, page, title.trim() || t("connections.targets.dbTitleDefault")));
      } else {
        const db = databases?.find((d) => d.id === chosen);
        if (!db) return;
        ondone(await connections.addExisting(connection, db));
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<form class="form" onsubmit={submit}>
  <div class="segmented" role="radiogroup" aria-label={t("connections.targets.addTitle")}>
    <label><input type="radio" name="mode-{id}" value="create" bind:group={mode} />{t("connections.targets.create")}</label>
    <label><input type="radio" name="mode-{id}" value="existing" bind:group={mode} />{t("connections.targets.existing")}</label>
  </div>

  {#if mode === "create"}
    <div class="field">
      <label class="field__label" for="db-title-{id}">{t("connections.targets.dbTitle")}</label>
      <input id="db-title-{id}" type="text" maxlength="100" bind:value={title} />
    </div>
    <div class="field">
      <label class="field__label" for="place-{id}">{t("connections.targets.place")}</label>
      {#if pages.length > 0}
        <select id="place-{id}" bind:value={page} aria-describedby="place-hint-{id}">
          {#each pages as p (p.id)}
            <option value={p.id}>{p.title || p.id}</option>
          {/each}
        </select>
        <p class="field__hint" id="place-hint-{id}">{t("connections.targets.placeHint")}</p>
      {:else if !loading}
        <div class="share" id="place-{id}">
          <p>{t("connections.targets.noPages")}</p>
          <ol>
            <li>{t("connections.targets.share1")}</li>
            <li>{t("connections.targets.share2")}</li>
            <li>{t("connections.targets.share3")}</li>
          </ol>
        </div>
      {/if}
    </div>
  {:else}
    <div class="field">
      <label class="field__label" for="db-{id}">{t("connections.targets.database")}</label>
      <select id="db-{id}" bind:value={chosen} disabled={!databases || databases.length === 0}>
        <option value="" disabled>{t("connections.targets.choose")}</option>
        {#each databases ?? [] as db (db.id)}
          <option value={db.id}>{databaseLabel(db)}</option>
        {/each}
      </select>
      {#if databases && databases.length === 0}<p class="field__hint">{t("connections.targets.noDatabases")}</p>{/if}
    </div>
  {/if}

  {#if busy && mode === "create"}<p role="status">{t("connections.targets.creating")}</p>{/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}

  <div class="actions">
    <button class="button" type="button" disabled={busy} onclick={oncancel}>{cancelLabel}</button>
    {#if mode === "create"}
      <button class="button button--primary" type="submit" disabled={busy || page === ""}>
        {t("connections.targets.createButton")}
      </button>
    {:else}
      <button class="button button--primary" type="submit" disabled={busy || chosen === ""}>
        {t("connections.targets.addButton")}
      </button>
    {/if}
  </div>
</form>

<style>
  .form {
    display: grid;
    gap: var(--space-3);
  }

  .share {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-sunken);
  }

  .share ol {
    margin: 0;
    padding-left: var(--space-5);
  }
</style>
