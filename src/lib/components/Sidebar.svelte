<script lang="ts">
  // Transcripts opened or saved recently. The list keeps its order; new ones
  // come in on top, and the user sorts it by dragging or with ⌥↑/⌥↓ (#48).
  import { tick } from "svelte";
  import { announce } from "$lib/announcer.svelte";
  import { moveRecent } from "$lib/document/session.svelte";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { fileName } from "$lib/import/text";
  import { settings } from "$lib/settings.svelte";
  import { formatPercent } from "$lib/format";
  import { importer, recordingName } from "$lib/import/importer.svelte";
  import { batch } from "$lib/import/batch.svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { RELEASES_URL } from "$lib/links";
  import { updater } from "$lib/update/updater.svelte";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { popup, revealLabel } from "$lib/contextmenu";

  interface Props {
    active: string | null;
    /** The view on the right, to mark the import or the batch as open. */
    view: string;
    onopen: (path: string) => void;
    onnew: () => void;
    /** Takes a transcript off the list; the file stays (#49). */
    onremove: (path: string) => Promise<void>;
    /** Back to the single import or the batch (#16). */
    onimport: () => void;
    onbatch: () => void;
  }

  let { active, view, onopen, onnew, onremove, onimport, onbatch }: Props = $props();

  // Work in progress (#16): the single import and the batch, until done.
  const importState = $derived.by(() => {
    const p = importer.phase;
    const percent = (ratio: number | null) => (ratio === null || ratio === 0 ? "" : formatPercent(ratio, i18n.locale));
    switch (p.name) {
      case "downloading":
        return { name: p.url.replace(/^https?:\/\/(www\.)?/, ""), state: t("sidebar.work.downloading", { percent: percent(p.ratio) }).trim() };
      case "probing":
        return { name: fileName(p.path), state: t("sidebar.work.probing") };
      case "chooseTrack":
        return { name: fileName(p.path), state: t("sidebar.work.chooseTrack") };
      case "converting":
        return { name: fileName(p.path), state: t("sidebar.work.converting", { percent: percent(p.ratio) }).trim() };
      case "ready":
        return { name: recordingName(p), state: t("sidebar.work.ready") };
      case "transcribing":
        return { name: recordingName(p), state: t("sidebar.work.transcribing", { percent: percent(p.ratio) }).trim() };
      case "transcribed":
        return p.savedPath === null || p.dirty ? { name: recordingName(p), state: t("sidebar.work.unsaved") } : null;
      default:
        return null;
    }
  });

  const batchState = $derived.by(() => {
    if (batch.items.length === 0) return null;
    const running = batch.items.find((i) => i.state.name === "running");
    if (running && running.state.name === "running") {
      const ratio = running.state.ratio;
      return t("sidebar.work.batchRunning", {
        name: fileName(running.path),
        percent: ratio > 0 ? `· ${formatPercent(ratio, i18n.locale)}` : "",
      }).trim();
    }
    const done = batch.items.filter((i) => i.state.name === "done").length;
    return t("sidebar.work.batchDone", { done, count: batch.items.length });
  });

  let newButton: HTMLButtonElement | undefined = $state();

  // A newer version (#56): a quiet notice at the bottom.
  const update = $derived(updater.phase);

  function openNotes(event: MouseEvent) {
    event.preventDefault();
    void openUrl(RELEASES_URL);
  }

  /** Right click on a transcript (#110): open, show in Finder, remove. */
  function onItemMenu(event: MouseEvent, path: string) {
    event.preventDefault();
    void popup(
      [
        { id: "open", text: t("contextMenu.open"), action: () => onopen(path) },
        { id: "reveal", text: revealLabel(), action: () => void revealItemInDir(path) },
        null,
        { id: "remove", text: t("contextMenu.removeFromList"), action: () => void remove(path) },
      ],
      { x: event.clientX, y: event.clientY },
    );
  }

  /** Removes the entry and keeps the focus in the list. */
  async function remove(path: string) {
    const index = settings.recentTranscripts.indexOf(path);
    await onremove(path);
    announce(t("sidebar.removed", { name: label(path) }));
    await tick();
    const next = settings.recentTranscripts[Math.min(index, settings.recentTranscripts.length - 1)];
    const target = next ? list?.querySelector<HTMLButtonElement>(`[data-path="${CSS.escape(next)}"]`) : newButton;
    target?.focus();
  }

  function folder(path: string): string {
    const parts = path.split(/[\\/]/);
    return parts.length > 1 ? parts[parts.length - 2] : "";
  }

  const label = (path: string) => fileName(path).replace(/\.md$/i, "");

  let list: HTMLUListElement | undefined = $state();

  /** Pixels a pointer moves before a press becomes a drag. */
  const DRAG_START = 4;

  let drag = $state<{ path: string; startY: number; active: boolean; dropAt: number } | null>(null);
  /** A drag just ended on the item: its click must not open it. */
  let dragged = false;

  function onpointerdown(event: PointerEvent, path: string) {
    if (event.button !== 0) return;
    drag = { path, startY: event.clientY, active: false, dropAt: -1 };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function onpointermove(event: PointerEvent) {
    if (!drag || !list) return;
    if (!drag.active && Math.abs(event.clientY - drag.startY) < DRAG_START) return;
    drag.active = true;
    // The gap before the first item whose middle is below the pointer.
    const items = [...list.children] as HTMLElement[];
    const at = items.findIndex((li) => {
      const box = li.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    drag.dropAt = at === -1 ? items.length : at;
  }

  function onpointerup() {
    if (!drag) return;
    const { path, active, dropAt } = drag;
    drag = null;
    if (!active) return;
    dragged = true;
    setTimeout(() => (dragged = false), 0);
    const from = settings.recentTranscripts.indexOf(path);
    const to = dropAt > from ? dropAt - 1 : dropAt;
    if (to !== from) void move(path, to);
  }

  function cancelDrag(event: KeyboardEvent) {
    if (event.key === "Escape" && drag?.active) {
      drag = null;
      dragged = true;
      setTimeout(() => (dragged = false), 0);
    }
  }

  async function move(path: string, to: number) {
    await moveRecent(path, to);
    const list = settings.recentTranscripts;
    announce(
      t("sidebar.moved", { name: label(path), position: list.indexOf(path) + 1, total: list.length }),
    );
  }

  async function onkeydown(event: KeyboardEvent, path: string) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const from = settings.recentTranscripts.indexOf(path);
    const to = from + (event.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= settings.recentTranscripts.length) return;
    await move(path, to);
    await tick();
    list?.querySelector<HTMLButtonElement>(`[data-path="${CSS.escape(path)}"]`)?.focus();
  }
</script>

<svelte:window onkeydown={cancelDrag} />

<nav class="sidebar" aria-labelledby="sidebar-title">
  <div class="titlebar" data-tauri-drag-region></div>
  <button class="button new" type="button" bind:this={newButton} onclick={onnew}>{t("sidebar.new")}</button>
  {#if importState || batchState}
    <h2 id="sidebar-work-title" class="sidebar__title">{t("sidebar.work.title")}</h2>
    <ul class="list work" aria-labelledby="sidebar-work-title">
      {#if importState}
        <li>
          <button
            class="item"
            class:item--active={view === "import"}
            type="button"
            aria-current={view === "import" ? "page" : undefined}
            onclick={onimport}
          >
            <span class="item__name">{importState.name}</span>
            <span class="item__folder text-secondary">{importState.state}</span>
          </button>
        </li>
      {/if}
      {#if batchState}
        <li>
          <button
            class="item"
            class:item--active={view === "batch"}
            type="button"
            aria-current={view === "batch" ? "page" : undefined}
            onclick={onbatch}
          >
            <span class="item__name">{t("sidebar.work.batch")}</span>
            <span class="item__folder text-secondary">{batchState}</span>
          </button>
        </li>
      {/if}
    </ul>
  {/if}
  <h2 id="sidebar-title" class="sidebar__title">{t("sidebar.title")}</h2>
  {#if settings.recentTranscripts.length === 0}
    <p class="sidebar__empty text-secondary">{t("sidebar.empty")}</p>
  {:else}
    <p id="sidebar-reorder-hint" class="visually-hidden">{t("sidebar.reorderHint")}</p>
    <ul class="list" class:list--dragging={drag?.active} bind:this={list}>
      {#each settings.recentTranscripts as path, i (path)}
        <li
          class:drop-before={drag?.active && drag.dropAt === i}
          class:drop-after={drag?.active && drag.dropAt === settings.recentTranscripts.length && i === drag.dropAt - 1}
          class:dragging={drag?.active && drag.path === path}
        >
          <button
            class="item"
            class:item--active={path === active}
            type="button"
            data-path={path}
            aria-current={path === active ? "page" : undefined}
            aria-describedby="sidebar-reorder-hint"
            title={path}
            onclick={() => {
              if (!dragged) onopen(path);
            }}
            onpointerdown={(e) => onpointerdown(e, path)}
            {onpointermove}
            {onpointerup}
            onpointercancel={() => (drag = null)}
            onkeydown={(e) => void onkeydown(e, path)}
            oncontextmenu={(e) => onItemMenu(e, path)}
          >
            <span class="item__name">{label(path)}</span>
            <span class="item__folder text-secondary">{folder(path)}</span>
          </button>
          <button
            class="remove"
            type="button"
            aria-label={t("sidebar.remove", { name: label(path) })}
            title={t("sidebar.remove", { name: label(path) })}
            onclick={() => void remove(path)}>×</button
          >
        </li>
      {/each}
    </ul>
  {/if}
  {#if update.name === "available" || update.name === "prepared" || update.name === "downloading" || update.name === "ready" || (update.name === "failed" && update.version)}
    <section class="update" aria-labelledby="sidebar-update-title">
      <h2 id="sidebar-update-title" class="update__title">
        {t(update.name === "prepared" ? "update.onQuit" : "update.available", { version: update.version ?? "" })}
      </h2>
      {#if update.name === "downloading"}
        <p class="update__state text-secondary">
          {t("update.downloading", {
            version: update.version,
            percent: update.ratio === null ? "" : formatPercent(update.ratio, i18n.locale),
          }).trim()}
        </p>
        <progress max="1" value={update.ratio ?? undefined} aria-labelledby="sidebar-update-title"></progress>
      {:else if update.name === "ready"}
        <p class="update__state text-secondary">{t("update.restarting")}</p>
      {:else}
        {#if update.name === "failed"}
          <p class="update__state update__error">{update.message}</p>
        {/if}
        <div class="update__actions">
          <button class="button" type="button" onclick={() => void updater.install()}>
            {t(update.name === "failed" ? "update.retry" : update.name === "prepared" ? "update.restartNow" : "update.install")}
          </button>
          <a href={RELEASES_URL} title={t("about.opensInBrowser")} onclick={openNotes}>{t("update.notes")}</a>
        </div>
      {/if}
    </section>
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

  .work {
    margin-bottom: var(--space-2);
  }

  .update {
    display: grid;
    gap: var(--space-2);
    margin-top: auto;
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
    font-size: var(--font-size-sm);
  }

  .update__title {
    font-size: inherit;
    font-weight: var(--font-weight-semibold);
  }

  .update__state {
    margin: 0;
  }

  .update__error {
    color: var(--status-error);
  }

  .update progress {
    width: 100%;
  }

  .update__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .update__actions a {
    color: var(--accent-ink);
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

  .list li {
    position: relative;
  }

  /* Remove from the list (#49): on hover, for the open entry and with focus. */
  .remove {
    position: absolute;
    top: 50%;
    right: var(--space-1);
    translate: 0 -50%;
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
    line-height: 1;
    opacity: 0;
  }

  li:hover .remove,
  li:focus-within .remove,
  .item--active + .remove {
    opacity: 1;
  }

  .remove:hover {
    color: var(--text);
    background: color-mix(in srgb, var(--text) 10%, transparent);
  }

  .remove:focus-visible {
    outline: var(--focus-width) solid var(--focus-ring);
    outline-offset: -2px;
  }

  .list--dragging .remove {
    display: none;
  }

  .list--dragging {
    cursor: grabbing;
  }

  .list--dragging .item:hover {
    background: transparent;
  }

  .dragging {
    opacity: 0.5;
  }

  /* Where the dragged item would land. */
  .drop-before {
    box-shadow: 0 -2px 0 var(--accent-ink);
  }

  .drop-after {
    box-shadow: 0 2px 0 var(--accent-ink);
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

  /* Room for the remove button. */
  .item {
    padding-right: calc(var(--space-1) + 1.5rem);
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
