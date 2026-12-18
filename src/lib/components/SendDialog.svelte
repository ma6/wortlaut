<script lang="ts">
  // Send the open transcript to one of the targets: a database in a Notion
  // connection (#75) or a space in a Confluence connection (#76, #77).
  // Always a new page, never a sync. Work notes stay behind; before real
  // names leave the computer, the dialog asks.
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { announce } from "$lib/announcer.svelte";
  import type { DocumentSession } from "$lib/document/session.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { setSetting, settings } from "$lib/settings.svelte";
  import { pageLabels, toStorage, type FieldLabels } from "$lib/export/remote/confluence";
  import { FIELD_KEYS, transcriptFields } from "$lib/export/remote/fields";
  import { notionProperties, toNotionMarkdown, type Column, type Uncertain } from "$lib/export/remote/notion";
  import { transcriptParts } from "$lib/export/remote/parts";
  import { Sender, serviceName } from "$lib/export/remote/send.svelte";
  import {
    isConfluenceTarget,
    preselect,
    siteOf,
    targetName,
    usableTargets,
    type ConfluenceTarget,
    type NotionTarget,
    type Target,
  } from "$lib/export/remote/targets";

  let { session, onpseudonymise }: { session: DocumentSession; onpseudonymise: () => void } = $props();

  let dialog: HTMLDialogElement;
  const sender = new Sender("notion");
  let title = $state("");
  let chosen = $state("");
  let warning = $state<string | null>(null);
  /** Name of the target of the last send, for the result. */
  let sentTo = $state("");

  const UNCERTAIN: readonly Uncertain[] = ["highlight", "plain"];
  const targets = $derived(usableTargets(settings.targets, settings.connections));
  const target = $derived(targets.find((x) => x.id === chosen) ?? null);
  const phase = $derived(sender.phase);
  const name = (x: Target) => targetName(x, settings.connections);
  const connectionOf = (x: Target) => settings.connections.find((c) => c.id === x.connection);

  export function open(): void {
    sender.reset();
    warning = null;
    title = session.meta.title;
    chosen = preselect(targets, settings.lastTarget)?.id ?? "";
    dialog.showModal();
  }

  function openSettings(): void {
    void invoke("open_settings", { title: t("settings.title"), section: "connections" });
    dialog.close();
  }

  async function sendTo(x: Target): Promise<{ url: string }> {
    return isConfluenceTarget(x) ? sendToConfluence(x) : sendToNotion(x);
  }

  async function sendToConfluence(x: ConfluenceTarget): Promise<{ url: string }> {
    const connection = connectionOf(x);
    if (connection?.kind !== "confluence") throw { code: "notFound" };
    const fields = transcriptFields(session.meta, title);
    const labels = Object.fromEntries(FIELD_KEYS.map((key) => [key, t(`send.fields.${key}`)])) as FieldLabels;
    const storage = toStorage(transcriptParts(session.currentBody()), fields, labels, settings.remoteUncertain);
    const sent = await invoke<{ url: string; labelsFailed: boolean }>("confluence_send", {
      connection: connection.id,
      site: siteOf(connection),
      spaceKey: x.spaceKey,
      spaceId: x.spaceId,
      parent: x.parent || null,
      title: title.trim(),
      storage,
      labels: pageLabels(fields),
    });
    warning = sent.labelsFailed ? t("send.labelsFailed") : null;
    return sent;
  }

  async function sendToNotion(x: NotionTarget): Promise<{ url: string }> {
    const columns = await invoke<Column[]>("notion_columns", { connection: x.connection, id: x.dataSource });
    const fields = transcriptFields(session.meta, title);
    const { properties, missing } = notionProperties(fields, x.mapping, columns);
    warning = missing.length > 0 ? t("send.missingColumns", { names: missing.join(", ") }) : null;
    const parts = toNotionMarkdown(transcriptParts(session.currentBody()), settings.remoteUncertain);
    return invoke<{ url: string }>("notion_send", {
      connection: x.connection,
      dataSource: x.dataSource,
      properties,
      parts,
    });
  }

  async function run(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const x = target;
    if (sender.busy || !x || title.trim() === "") return;
    if (!(await sender.confirmNames(session.meta.pseudonymized))) return;
    sentTo = name(x);
    sender.target = connectionOf(x)?.kind ?? "notion";
    void setSetting("lastTarget", x.id);
    const ok = await sender.run(() => sendTo(x), title);
    announce(ok ? t("send.done", { target: sentTo }) : sender.phase.name === "failed" ? sender.phase.message : "");
  }

  /** The page opens in the browser; the dialog has done its job. */
  function openPage(url: string): void {
    void openUrl(url);
    dialog.close();
  }

  function pseudonymise(): void {
    dialog.close();
    onpseudonymise();
  }

  function oncancel(event: Event): void {
    // Escape stops a running send first; the dialog stays for the result.
    if (sender.busy) {
      event.preventDefault();
      void sender.cancel();
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="send-title" {oncancel}>
  <form onsubmit={run}>
    <h2 id="send-title">{t("send.title")}</h2>

    {#if targets.length === 0}
      <p>{t("send.noTarget")}</p>
      <div class="actions">
        <button class="button" type="button" onclick={() => dialog.close()}>{t("send.cancel")}</button>
        <button class="button button--primary" type="button" onclick={openSettings}>{t("send.openSettings")}</button>
      </div>
    {:else if phase.name === "done"}
      <p role="status">{t("send.done", { target: sentTo })}</p>
      {#if warning}<p class="text-secondary small">{warning}</p>{/if}
      <div class="actions">
        {#if phase.url}
          <button class="button" type="button" onclick={() => openPage(phase.url)}>{t("send.openPage")}</button>
        {/if}
        <button class="button button--primary" type="button" onclick={() => dialog.close()}>{t("send.close")}</button>
      </div>
    {:else}
      <div class="field">
        <label class="field__label" for="send-target">{t("send.target")}</label>
        <select id="send-target" bind:value={chosen} disabled={sender.busy} aria-describedby="send-intro">
          {#each targets as x (x.id)}
            <option value={x.id}>{name(x)}</option>
          {/each}
        </select>
        <p class="field__hint" id="send-intro">{t("send.intro")}</p>
      </div>

      <div class="field">
        <label class="field__label" for="send-page">{t("send.titleLabel")}</label>
        <input id="send-page" type="text" required maxlength="200" bind:value={title} disabled={sender.busy} />
      </div>

      <fieldset class="field" disabled={sender.busy}>
        <legend class="field__label">{t("send.uncertain.label")}</legend>
        <div class="segmented">
          {#each UNCERTAIN as choice (choice)}
            <label>
              <input
                type="radio"
                name="send-uncertain"
                value={choice}
                checked={settings.remoteUncertain === choice}
                onchange={() => void setSetting("remoteUncertain", choice)}
              />
              {t(`send.uncertain.${choice}`)}
            </label>
          {/each}
        </div>
        <p class="field__hint">{t("send.uncertain.hint")}</p>
      </fieldset>

      {#if !session.meta.pseudonymized}
        <div class="notice">
          <p>{t("send.notPseudonymized", { target: target ? name(target) : serviceName("notion") })}</p>
          <button class="button" type="button" disabled={sender.busy} onclick={pseudonymise}>{t("pseudonym.open")}</button>
        </div>
      {/if}

      {#if phase.name === "sending"}
        <div class="progress">
          <progress max={phase.total} value={phase.done}></progress>
          <p role="status" class="small">{t("send.sending", { done: phase.done, total: phase.total })}</p>
        </div>
      {/if}
      {#if phase.name === "failed"}<p role="alert" class="error">{phase.message}</p>{/if}

      <div class="actions">
        {#if sender.busy}
          <button class="button" type="button" onclick={() => void sender.cancel()}>{t("send.stop")}</button>
        {:else}
          <button class="button" type="button" onclick={() => dialog.close()}>{t("send.cancel")}</button>
        {/if}
        <button class="button button--primary" type="submit" disabled={sender.busy || !target || title.trim() === ""}>
          {t("send.send")}
        </button>
      </div>
    {/if}
  </form>
</dialog>

<style>
  dialog {
    width: min(32rem, calc(100vw - 2 * var(--space-5)));
    padding: var(--space-5);
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    color: var(--text);
  }

  dialog::backdrop {
    background: color-mix(in srgb, black 30%, transparent);
  }

  form {
    display: grid;
    gap: var(--space-3);
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  p {
    margin: 0;
  }

  input[type="text"],
  select {
    width: 100%;
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .notice {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-sunken);
    box-shadow: inset 3px 0 0 var(--status-warning);
  }

  .progress {
    display: grid;
    gap: var(--space-1);
  }

  progress {
    width: 100%;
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
