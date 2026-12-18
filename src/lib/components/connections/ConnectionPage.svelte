<script lang="ts">
  // One connection (#79): name, status, its targets, a new token, removing.
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { connections } from "$lib/export/remote/connections.svelte";
  import { serviceName } from "$lib/export/remote/send.svelte";
  import { isConfluenceTarget, type Connection, type Target } from "$lib/export/remote/targets";
  import PageHeader from "../settings/PageHeader.svelte";
  import { statusText } from "./status";

  let {
    connection,
    onback,
    onopentarget,
    onaddtarget,
  }: {
    connection: Connection;
    onback: () => void;
    onopentarget: (x: Target) => void;
    onaddtarget: () => void;
  } = $props();

  let token = $state("");
  let busy = $state(false);
  let tokenError = $state<string | null>(null);
  const status = $derived(connections.status[connection.id]);
  const targets = $derived(connections.targetsOf(connection));
  const id = $derived(connection.id);

  async function replaceToken(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || token.trim() === "") return;
    busy = true;
    tokenError = null;
    try {
      await connections.replaceToken(connection, token);
      token = "";
      announce(t("connections.tokenSaved"));
    } catch (e) {
      tokenError = (e as Error).message;
    } finally {
      busy = false;
    }
  }

  async function remove(): Promise<void> {
    const name = connection.label;
    if (await connections.remove(connection)) {
      announce(t("connections.removed", { name }));
      onback();
    }
  }

  const meta = (x: Target) =>
    isConfluenceTarget(x)
      ? t("connections.targets.inSpace", { key: x.spaceKey })
      : t("connections.targets.mappedCount", { count: Object.keys(x.mapping).length });
  const service = $derived(serviceName(connection.kind));
  const tokenLabel = $derived(
    connection.kind === "notion"
      ? t("connections.notion.token")
      : connection.flavor === "cloud"
        ? t("connections.confluence.apiToken")
        : t("connections.confluence.pat"),
  );
</script>

<PageHeader back={t("connections.title")} title={connection.label} {onback} />
<p class="text-secondary" role="status">
  {service} · {status?.name === "ok" ? t("connections.connected", { workspace: status.workspace }) : statusText(status)}
</p>
{#if status?.name === "failed"}<p class="error">{status.message}</p>{/if}

<div class="rows">
  <div class="row">
    <label for="conn-name-{id}">{t("connections.label")}</label>
    <input
      id="conn-name-{id}"
      type="text"
      maxlength="80"
      value={connection.label}
      onchange={(e) => void connections.rename(connection, e.currentTarget.value)}
    />
  </div>
  {#if connection.kind === "confluence"}
    <div class="row">
      <span class="row__label">{t("connections.confluence.url")}</span>
      <span class="row__meta">{connection.url}</span>
    </div>
    {#if connection.email}
      <div class="row">
        <span class="row__label">{t("connections.confluence.email")}</span>
        <span class="row__meta">{connection.email}</span>
      </div>
    {/if}
  {/if}
</div>

<h3>{t("connections.targets.title")}</h3>
{#if targets.length > 0}
  <ul class="rows" aria-label={t("connections.targets.title")}>
    {#each targets as target (target.id)}
      <li>
        <button class="row row--link" type="button" onclick={() => onopentarget(target)}>
          <span class="row__label">{target.label}</span>
          <span class="row__meta">{meta(target)}</span>
          <span class="chevron" aria-hidden="true">›</span>
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="text-secondary">{t(`connections.targets.none.${connection.kind}`)}</p>
{/if}
<button class="button start" type="button" onclick={onaddtarget}>{t("connections.targets.add")}</button>

<h3>{t("connections.tokenTitle")}</h3>
<form class="token" onsubmit={replaceToken}>
  <div class="rows">
    <div class="row">
      <label for="conn-token-{id}">{tokenLabel}</label>
      <input
        id="conn-token-{id}"
        type="password"
        autocomplete="off"
        spellcheck="false"
        placeholder={connection.kind === "notion" ? "ntn_…" : ""}
        bind:value={token}
      />
    </div>
  </div>
  <p class="field__hint">{t("connections.tokenHint", { service })}</p>
  {#if busy}<p role="status">{t("connections.checking")}</p>{/if}
  {#if tokenError}<p role="alert" class="error">{tokenError}</p>{/if}
  <button class="button start" type="submit" disabled={busy || token.trim() === ""}>{t("connections.replaceToken")}</button>
</form>

<button class="button start danger" type="button" onclick={() => void remove()}>{t("connections.removeButton")}</button>

<style>
  h3 {
    margin: var(--space-3) 0 0;
    font-size: var(--font-size-md);
  }

  .token {
    display: grid;
    gap: var(--space-2);
  }

  .start {
    justify-self: start;
  }

  .danger {
    margin-top: var(--space-4);
    color: var(--status-error);
  }
</style>
