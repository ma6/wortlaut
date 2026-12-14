<script lang="ts">
  // Transcripts opened or saved recently, newest first.
  import { t } from "$lib/i18n/index.svelte";
  import { fileName } from "$lib/import/text";
  import { settings } from "$lib/settings.svelte";

  interface Props {
    active: string | null;
    onopen: (path: string) => void;
    onnew: () => void;
  }

  let { active, onopen, onnew }: Props = $props();

  function folder(path: string): string {
    const parts = path.split(/[\\/]/);
    return parts.length > 1 ? parts[parts.length - 2] : "";
  }
</script>

<nav class="sidebar" aria-labelledby="sidebar-title">
  <div class="titlebar" data-tauri-drag-region></div>
  <button class="button new" type="button" onclick={onnew}>{t("sidebar.new")}</button>
  <h2 id="sidebar-title" class="sidebar__title">{t("sidebar.title")}</h2>
  {#if settings.recentTranscripts.length === 0}
    <p class="sidebar__empty text-secondary">{t("sidebar.empty")}</p>
  {:else}
    <ul class="list">
      {#each settings.recentTranscripts as path (path)}
        <li>
          <button
            class="item"
            class:item--active={path === active}
            type="button"
            aria-current={path === active ? "page" : undefined}
            title={path}
            onclick={() => onopen(path)}
          >
            <span class="item__name">{fileName(path).replace(/\.md$/i, "")}</span>
            <span class="item__folder text-secondary">{folder(path)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</nav>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 0 var(--space-3) var(--space-4);
    background: var(--sidebar);
    border-right: var(--border-width) solid var(--separator);
    min-height: 0;
    overflow-y: auto;
  }

  .titlebar {
    height: var(--titlebar-height);
    flex: none;
  }

  .new {
    align-self: stretch;
    margin-bottom: var(--space-2);
  }

  .sidebar__title {
    padding: 0 var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--text-secondary);
  }

  .sidebar__empty {
    padding: 0 var(--space-1);
    font-size: var(--font-size-sm);
  }

  .list {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .item {
    display: grid;
    width: 100%;
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
  }

  .item:hover {
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }

  .item--active {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }

  .item:focus-visible {
    outline: var(--focus-width) solid var(--focus-ring);
    outline-offset: -2px;
  }

  .item__name,
  .item__folder {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item__folder {
    font-size: var(--font-size-sm);
  }
</style>
