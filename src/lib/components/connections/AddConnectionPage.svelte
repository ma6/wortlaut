<script lang="ts">
  // Connect a service (#79, #76, #77): Notion with the token of an
  // integration, Confluence with its address and a token. Then straight on
  // to a target for the transcripts.
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { ATLASSIAN_API_TOKENS_URL, confluenceTokensUrl, NOTION_INTEGRATIONS_URL } from "$lib/links";
  import { connections } from "$lib/export/remote/connections.svelte";
  import { flavorOf, normalizeUrl, type Connection, type ConnectionKind } from "$lib/export/remote/targets";
  import PageHeader from "../settings/PageHeader.svelte";

  let { onback, onconnected }: { onback: () => void; onconnected: (c: Connection) => void } = $props();

  let kind = $state<ConnectionKind>("notion");
  let url = $state("");
  let email = $state("");
  let token = $state("");
  let label = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);

  const flavor = $derived(url.trim() ? flavorOf(normalizeUrl(url)) : null);
  const ready = $derived(
    token.trim() !== "" && (kind === "notion" || (url.trim() !== "" && (flavor !== "cloud" || email.trim() !== ""))),
  );

  async function connect(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || !ready) return;
    busy = true;
    error = null;
    try {
      const connection = await connections.add(
        kind === "notion" ? { kind, label, token } : { kind, label, token, url, email },
      );
      announce(t("connections.connected", { workspace: connection.label }));
      onconnected(connection);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<PageHeader back={t("connections.title")} title={t("connections.addTitle")} {onback} />

<form class="steps" onsubmit={connect}>
  <div class="segmented" role="radiogroup" aria-label={t("connections.service")}>
    <label><input type="radio" name="add-kind" value="notion" bind:group={kind} disabled={busy} />Notion</label>
    <label><input type="radio" name="add-kind" value="confluence" bind:group={kind} disabled={busy} />Confluence</label>
  </div>

  {#if kind === "notion"}
    <div class="step">
      <h3>{t("connections.notion.step1")}</h3>
      <p class="field__hint">{t("connections.notion.step1Text")}</p>
      <button class="button" type="button" onclick={() => void openUrl(NOTION_INTEGRATIONS_URL)}>
        {t("connections.notion.openIntegrations")}
      </button>
    </div>

    <div class="step">
      <h3>{t("connections.notion.step2")}</h3>
      <div class="rows">
        <div class="row">
          <label for="add-token">{t("connections.notion.token")}</label>
          <input id="add-token" type="password" autocomplete="off" spellcheck="false" placeholder="ntn_…" bind:value={token} />
        </div>
        <div class="row">
          <label for="add-label">{t("connections.label")}</label>
          <input id="add-label" type="text" maxlength="80" aria-describedby="add-label-hint" bind:value={label} />
        </div>
      </div>
      <p class="field__hint" id="add-label-hint">{t("connections.labelHint")}</p>
    </div>
  {:else}
    <div class="step">
      <h3>{t("connections.confluence.step1")}</h3>
      <div class="rows">
        <div class="row">
          <label for="add-url">{t("connections.confluence.url")}</label>
          <input
            id="add-url"
            type="url"
            autocomplete="url"
            spellcheck="false"
            placeholder="https://firma.atlassian.net"
            aria-describedby="add-url-hint"
            bind:value={url}
          />
        </div>
      </div>
      <p class="field__hint" id="add-url-hint" aria-live="polite">
        {flavor ? t(`connections.confluence.${flavor}`) : t("connections.confluence.urlHint")}
      </p>
    </div>

    <div class="step">
      {#if flavor === "dataCenter"}
        <h3>{t("connections.confluence.step2DataCenter")}</h3>
        <p class="field__hint">{t("connections.confluence.step2DataCenterText")}</p>
        <button class="button" type="button" onclick={() => void openUrl(confluenceTokensUrl(normalizeUrl(url)))}>
          {t("connections.confluence.openTokens")}
        </button>
      {:else}
        <h3>{t("connections.confluence.step2Cloud")}</h3>
        <p class="field__hint">{t("connections.confluence.step2CloudText")}</p>
        <button class="button" type="button" onclick={() => void openUrl(ATLASSIAN_API_TOKENS_URL)}>
          {t("connections.confluence.openApiTokens")}
        </button>
      {/if}
    </div>

    <div class="step">
      <h3>{t("connections.confluence.step3")}</h3>
      <div class="rows">
        {#if flavor !== "dataCenter"}
          <div class="row">
            <label for="add-email">{t("connections.confluence.email")}</label>
            <input id="add-email" type="email" autocomplete="email" spellcheck="false" bind:value={email} />
          </div>
        {/if}
        <div class="row">
          <label for="add-token">
            {flavor === "dataCenter" ? t("connections.confluence.pat") : t("connections.confluence.apiToken")}
          </label>
          <input id="add-token" type="password" autocomplete="off" spellcheck="false" bind:value={token} />
        </div>
        <div class="row">
          <label for="add-label">{t("connections.label")}</label>
          <input id="add-label" type="text" maxlength="80" aria-describedby="add-label-hint" bind:value={label} />
        </div>
      </div>
      <p class="field__hint" id="add-label-hint">{t("connections.labelHint")}</p>
    </div>
  {/if}

  {#if busy}<p role="status">{t("connections.checking")}</p>{/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}

  <div class="actions">
    <button class="button" type="button" disabled={busy} onclick={onback}>{t("connections.cancel")}</button>
    <button class="button button--primary" type="submit" disabled={busy || !ready}>
      {t("connections.connect")}
    </button>
  </div>
</form>

<style>
  .steps {
    display: grid;
    gap: var(--space-5);
  }

  .step {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }

  .step .rows {
    justify-self: stretch;
  }

  h3 {
    margin: 0;
    font-size: var(--font-size-md);
  }
</style>
