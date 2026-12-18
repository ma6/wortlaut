<script lang="ts">
  // One Notion connection in Settings › Connections (#75): its name, its
  // targets with their column mapping, and adding a target, either a database
  // Wortlaut creates under a page shared with the integration (Notion does
  // not let internal integrations create at the top of a workspace), or one
  // that exists.
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { setSetting, settings } from "$lib/settings.svelte";
  import {
    columnsFor,
    databaseSchema,
    MAPPED_KEYS,
    suggestMapping,
    type Column,
    type MappedKey,
  } from "$lib/export/remote/notion";
  import { FIELD_KEYS } from "$lib/export/remote/fields";
  import { errorText } from "$lib/export/remote/send.svelte";
  import { account, newId, removeConnection, type Connection, type Target } from "$lib/export/remote/targets";

  let { connection, startAdding = false }: { connection: Connection; startAdding?: boolean } = $props();

  interface Database {
    id: string;
    title: string;
    database: string;
  }
  interface Page {
    id: string;
    title: string;
  }

  let status = $state("");
  let error = $state<string | null>(null);
  let busy = $state(false);
  // svelte-ignore state_referenced_locally
  let adding = $state(startAdding);
  let mode = $state<"create" | "existing">("create");
  let dbTitle = $state(t("connections.targets.dbTitleDefault"));
  /** Id of the shared page the new database goes under. */
  let place = $state("");
  let pages = $state<Page[]>([]);
  let databases = $state<Database[] | null>(null);
  let chosen = $state("");
  /** Columns per target, loaded when its mapping is opened. */
  let columns = $state<Record<string, Column[]>>({});

  const targets = $derived(settings.targets.filter((x) => x.connection === connection.id));
  const id = $derived(connection.id);

  onMount(() => {
    void check();
    if (adding) void loadPlaces();
    // Back from sharing a page in Notion: the list is up to date by itself.
    const refresh = () => {
      if (adding && !busy) void loadPlaces();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  });

  async function check(): Promise<void> {
    status = t("connections.checking");
    try {
      const me = await invoke<{ workspace: string }>("notion_check", { connection: id });
      status = t("connections.connected", { workspace: me.workspace || "Notion" });
    } catch (e) {
      status = "";
      error = errorText(e, "notion");
    }
  }

  async function loadPlaces(): Promise<void> {
    error = null;
    try {
      [pages, databases] = await Promise.all([
        invoke<Page[]>("notion_pages", { connection: id }),
        invoke<Database[]>("notion_databases", { connection: id }),
      ]);
      if (!pages.some((p) => p.id === place)) place = pages[0]?.id ?? "";
    } catch (e) {
      error = errorText(e, "notion");
    }
  }

  function openAdding(): void {
    adding = true;
    error = null;
    void loadPlaces();
  }

  async function addTarget(target: Target): Promise<void> {
    await setSetting("targets", [...$state.snapshot(settings.targets), target]);
    if (!settings.lastTarget) await setSetting("lastTarget", target.id);
    announce(t("connections.targets.added", { name: target.label }));
    adding = false;
  }

  async function create(): Promise<void> {
    if (!place) return;
    const title = dbTitle.trim() || t("connections.targets.dbTitleDefault");
    busy = true;
    error = null;
    const names = Object.fromEntries(FIELD_KEYS.map((key) => [key, t(`send.fields.${key}`)])) as Record<
      (typeof FIELD_KEYS)[number],
      string
    >;
    const { properties, mapping } = databaseSchema(names);
    try {
      const created = await invoke<{ id: string }>("notion_create_database", {
        connection: id,
        parent: place,
        title,
        properties,
      });
      await addTarget({ id: newId(), connection: id, label: title, dataSource: created.id, mapping });
    } catch (e) {
      error = errorText(e, "notion");
    } finally {
      busy = false;
    }
  }

  async function addExisting(): Promise<void> {
    const db = databases?.find((d) => d.id === chosen);
    if (!db) return;
    busy = true;
    error = null;
    try {
      const cols = await invoke<Column[]>("notion_columns", { connection: id, id: db.id });
      columns[db.id] = cols;
      await addTarget({ id: newId(), connection: id, label: db.title || db.database || "Notion", dataSource: db.id, mapping: suggestMapping(cols) });
    } catch (e) {
      error = errorText(e, "notion");
    } finally {
      busy = false;
    }
  }

  async function update(target: Target, change: Partial<Target>): Promise<void> {
    const list = $state.snapshot(settings.targets).map((x) => (x.id === target.id ? { ...x, ...change } : x));
    await setSetting("targets", list);
  }

  async function map(target: Target, key: MappedKey, column: string): Promise<void> {
    const mapping = { ...$state.snapshot(target.mapping) };
    if (column) mapping[key] = column;
    else delete mapping[key];
    await update(target, { mapping });
  }

  async function loadColumns(target: Target): Promise<void> {
    if (columns[target.dataSource]) return;
    try {
      columns[target.dataSource] = await invoke<Column[]>("notion_columns", { connection: id, id: target.dataSource });
    } catch (e) {
      error = errorText(e, "notion");
    }
  }

  async function removeTarget(target: Target): Promise<void> {
    await setSetting("targets", $state.snapshot(settings.targets).filter((x) => x.id !== target.id));
    announce(t("connections.targets.removed", { name: target.label }));
  }

  async function rename(value: string): Promise<void> {
    const label = value.trim();
    if (!label) return;
    const list = $state.snapshot(settings.connections).map((c) => (c.id === id ? { ...c, label } : c));
    await setSetting("connections", list);
  }

  async function remove(): Promise<void> {
    const name = connection.label;
    const confirmed = await ask(t("connections.removeMessage"), {
      title: t("connections.removeTitle", { name }),
      kind: "warning",
      okLabel: t("connections.removeConfirm"),
      cancelLabel: t("connections.keep"),
    });
    if (!confirmed) return;
    await invoke("secret_delete", { account: account(connection) }).catch(() => {});
    const next = removeConnection($state.snapshot(settings.connections), $state.snapshot(settings.targets), id);
    await setSetting("targets", next.targets);
    await setSetting("connections", next.connections);
    announce(t("connections.removed", { name }));
  }

  const dbLabel = (db: Database) => (db.database && db.database !== db.title ? `${db.database} › ${db.title}` : db.title || db.id);
</script>

<div class="group" role="group" aria-labelledby="conn-{id}-label">
  <div class="head">
    <div class="field name">
      <label class="field__label" id="conn-{id}-label" for="conn-{id}-name">{t("connections.label")}</label>
      <input id="conn-{id}-name" type="text" maxlength="80" value={connection.label} onchange={(e) => void rename(e.currentTarget.value)} />
    </div>
    <button class="button" type="button" onclick={() => void remove()}>{t("connections.remove")}</button>
  </div>
  <p role="status" class="text-secondary small">Notion{status ? ` · ${status}` : ""}</p>
  {#if error}<p role="alert" class="error">{error}</p>{/if}

  <div class="targets">
    <h4>{t("connections.targets.title")}</h4>
    {#each targets as target (target.id)}
      <div class="target">
        <div class="row">
          <label class="visually-hidden" for="target-{target.id}">{t("connections.targets.label")}</label>
          <input id="target-{target.id}" type="text" maxlength="80" value={target.label}
            onchange={(e) => e.currentTarget.value.trim() && void update(target, { label: e.currentTarget.value.trim() })} />
          <button class="button" type="button" onclick={() => void removeTarget(target)}>{t("connections.targets.remove")}</button>
        </div>
        <details ontoggle={(e) => e.currentTarget.open && void loadColumns(target)}>
          <summary>{t("connections.targets.mapping")}</summary>
          {#if columns[target.dataSource]}
            {@const cols = columns[target.dataSource]}
            <p class="field__hint">
              {t("connections.targets.mappingHint", { column: cols.find((c) => c.type === "title")?.name ?? "" })}
            </p>
            <div class="mapping">
              {#each MAPPED_KEYS as key (key)}
                <label for="map-{target.id}-{key}">{t(`send.fields.${key}`)}</label>
                <select id="map-{target.id}-{key}" value={target.mapping[key] ?? ""} onchange={(e) => void map(target, key, e.currentTarget.value)}>
                  <option value="">{t("connections.targets.notMapped")}</option>
                  {#each columnsFor(key, cols) as column (column.name)}
                    <option value={column.name}>{column.name}</option>
                  {/each}
                </select>
              {/each}
            </div>
          {/if}
        </details>
      </div>
    {:else}
      <p class="text-secondary small">{t("connections.targets.none")}</p>
    {/each}

    {#if adding}
      <div class="add">
        <div class="segmented" role="radiogroup" aria-label={t("connections.targets.add")}>
          <label><input type="radio" name="mode-{id}" value="create" bind:group={mode} />{t("connections.targets.create")}</label>
          <label><input type="radio" name="mode-{id}" value="existing" bind:group={mode} />{t("connections.targets.existing")}</label>
        </div>

        {#if mode === "create"}
          <div class="field">
            <label class="field__label" for="db-title-{id}">{t("connections.targets.dbTitle")}</label>
            <input id="db-title-{id}" type="text" maxlength="100" bind:value={dbTitle} />
          </div>
          <div class="field">
            <label class="field__label" for="place-{id}">{t("connections.targets.place")}</label>
            {#if pages.length > 0}
              <select id="place-{id}" bind:value={place} aria-describedby="place-hint-{id}">
                {#each pages as page (page.id)}
                  <option value={page.id}>{page.title || page.id}</option>
                {/each}
              </select>
              <p class="field__hint" id="place-hint-{id}">{t("connections.targets.placeHint")}</p>
            {:else}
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
          {#if busy}<p role="status">{t("connections.targets.creating")}</p>{/if}
          <div class="actions">
            <button class="button" type="button" onclick={() => void loadPlaces()} disabled={busy}>{t("connections.targets.reload")}</button>
            <button class="button" type="button" onclick={() => (adding = false)} disabled={busy}>{t("connections.cancel")}</button>
            <button class="button button--primary" type="button" onclick={() => void create()}
              disabled={busy || place === ""}>{t("connections.targets.createButton")}</button>
          </div>
        {:else}
          <div class="field">
            <label class="field__label" for="db-{id}">{t("connections.targets.database")}</label>
            <select id="db-{id}" bind:value={chosen} disabled={!databases || databases.length === 0}>
              <option value="" disabled>{t("connections.targets.choose")}</option>
              {#each databases ?? [] as db (db.id)}
                <option value={db.id}>{dbLabel(db)}</option>
              {/each}
            </select>
            {#if databases && databases.length === 0}<p class="field__hint">{t("connections.targets.noDatabases")}</p>{/if}
          </div>
          <div class="actions">
            <button class="button" type="button" onclick={() => void loadPlaces()} disabled={busy}>{t("connections.targets.reload")}</button>
            <button class="button" type="button" onclick={() => (adding = false)} disabled={busy}>{t("connections.cancel")}</button>
            <button class="button button--primary" type="button" onclick={() => void addExisting()}
              disabled={busy || chosen === ""}>{t("connections.targets.addButton")}</button>
          </div>
        {/if}
      </div>
    {:else}
      <button class="button add-button" type="button" onclick={openAdding}>{t("connections.targets.add")}</button>
    {/if}
  </div>
</div>

<style>
  .group {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  .head,
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
  }

  .name,
  .row input {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .targets {
    display: grid;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: var(--border-width) solid var(--separator);
  }

  h4 {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .target {
    display: grid;
    gap: var(--space-2);
  }

  .mapping {
    display: grid;
    grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-3);
    margin-top: var(--space-2);
  }

  .add {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-sunken);
  }

  .add input[type="text"],
  .add select {
    width: 100%;
  }

  .share {
    display: grid;
    gap: var(--space-2);
  }

  .share ol {
    margin: 0;
    padding-left: var(--space-5);
  }

  .add-button {
    justify-self: start;
  }

  p {
    margin: 0;
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .error {
    color: var(--status-error);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
