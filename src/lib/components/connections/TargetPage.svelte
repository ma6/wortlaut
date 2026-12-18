<script lang="ts">
  // One target (#79): its name and, for Notion, which detail goes into
  // which column; for Confluence (#76) the space and parent page.
  import { onMount } from "svelte";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { connections } from "$lib/export/remote/connections.svelte";
  import { columnsFor, MAPPED_KEYS, type Column, type MappedKey } from "$lib/export/remote/notion";
  import { isConfluenceTarget, type Connection, type NotionTarget, type Target } from "$lib/export/remote/targets";
  import PageHeader from "../settings/PageHeader.svelte";

  let { target, connection, onback }: { target: Target; connection: Connection; onback: () => void } = $props();

  let columns = $state<Column[] | null>(null);
  let error = $state<string | null>(null);
  const id = $derived(target.id);

  onMount(() => {
    if (isConfluenceTarget(target)) return;
    connections.columns(target).then(
      (c) => (columns = c),
      (e: Error) => (error = e.message),
    );
  });

  async function map(notion: NotionTarget, key: MappedKey, column: string): Promise<void> {
    const mapping = { ...$state.snapshot(notion.mapping) };
    if (column) mapping[key] = column;
    else delete mapping[key];
    await connections.updateTarget(notion, { mapping });
  }

  async function remove(): Promise<void> {
    const name = target.label;
    await connections.removeTarget(target);
    announce(t(`connections.targets.removed.${connection.kind}`, { name }));
    onback();
  }
</script>

<PageHeader back={connection.label} title={target.label} {onback} />
<p class="text-secondary">{t(`connections.targets.kind.${connection.kind}`)}</p>

<div class="rows">
  <div class="row">
    <label for="target-name-{id}">{t("connections.targets.label")}</label>
    <input
      id="target-name-{id}"
      type="text"
      maxlength="80"
      value={target.label}
      onchange={(e) => {
        const label = e.currentTarget.value.trim();
        if (label) void connections.updateTarget(target, { label });
      }}
    />
  </div>
</div>

{#if isConfluenceTarget(target)}
  <div class="rows">
    <div class="row">
      <span class="row__label">{t("connections.targets.space")}</span>
      <span class="row__meta">{target.spaceKey}</span>
    </div>
    <div class="row">
      <span class="row__label">{t("connections.targets.place")}</span>
      <span class="row__meta">{target.parentTitle || t("connections.targets.topOfSpace")}</span>
    </div>
  </div>
{:else}
{@const notion = target as NotionTarget}
<h3>{t("connections.targets.mapping")}</h3>
{#if columns}
  <p class="field__hint">
    {t("connections.targets.mappingHint", { column: columns.find((c) => c.type === "title")?.name ?? "" })}
  </p>
  <div class="rows">
    {#each MAPPED_KEYS as key (key)}
      <div class="row">
        <label for="map-{id}-{key}">{t(`send.fields.${key}`)}</label>
        <select id="map-{id}-{key}" value={notion.mapping[key] ?? ""} onchange={(e) => void map(notion, key, e.currentTarget.value)}>
          <option value="">{t("connections.targets.notMapped")}</option>
          {#each columnsFor(key, columns) as column (column.name)}
            <option value={column.name}>{column.name}</option>
          {/each}
        </select>
      </div>
    {/each}
  </div>
{:else if !error}
  <p class="text-secondary" role="status">{t("connections.targets.loadingColumns")}</p>
{/if}
{#if error}<p role="alert" class="error">{error}</p>{/if}
{/if}

<button class="button start danger" type="button" onclick={() => void remove()}>{t("connections.targets.remove")}</button>

<style>
  h3 {
    margin: var(--space-3) 0 0;
    font-size: var(--font-size-md);
  }

  .start {
    justify-self: start;
  }

  .danger {
    margin-top: var(--space-4);
    color: var(--status-error);
  }
</style>
