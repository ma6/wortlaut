<script lang="ts">
  // Connect a Notion workspace (#79): create an integration, paste its token,
  // name the connection. Then straight on to a database for the transcripts.
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { NOTION_INTEGRATIONS_URL } from "$lib/links";
  import { connections } from "$lib/export/remote/connections.svelte";
  import type { Connection } from "$lib/export/remote/targets";
  import PageHeader from "./PageHeader.svelte";

  let { onback, onconnected }: { onback: () => void; onconnected: (c: Connection) => void } = $props();

  let token = $state("");
  let label = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);

  async function connect(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || token.trim() === "") return;
    busy = true;
    error = null;
    try {
      const connection = await connections.add(token, label);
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

  {#if busy}<p role="status">{t("connections.checking")}</p>{/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}

  <div class="actions">
    <button class="button" type="button" disabled={busy} onclick={onback}>{t("connections.cancel")}</button>
    <button class="button button--primary" type="submit" disabled={busy || token.trim() === ""}>
      {t("connections.notion.connect")}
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
