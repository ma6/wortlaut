<script lang="ts">
  // Settings › Connections (#75): Notion instances side by side ("Kunde 1",
  // "Kunde 2"), each with its targets. A new connection takes two steps:
  // create an integration in Notion, paste its token. The token goes to the
  // keychain under the connection's id; Rust never hands it back.
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { NOTION_INTEGRATIONS_URL } from "$lib/links";
  import { setSetting, settings } from "$lib/settings.svelte";
  import { errorText } from "$lib/export/remote/send.svelte";
  import { account, newId, type Connection } from "$lib/export/remote/targets";
  import NotionConnection from "./NotionConnection.svelte";

  let adding = $state(false);
  let label = $state("");
  let token = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  /** The connection just made: its "add target" opens right away. */
  let fresh = $state<string | null>(null);

  function startAdding(): void {
    adding = true;
    label = "";
    token = "";
    error = null;
  }

  async function connect(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (token.trim() === "" || busy) return;
    busy = true;
    error = null;
    const connection: Connection = { id: newId(), kind: "notion", label: label.trim() };
    try {
      await invoke("secret_set", { account: account(connection), token });
      const me = await invoke<{ name: string; workspace: string }>("notion_check", { connection: connection.id });
      if (!connection.label) connection.label = me.workspace || "Notion";
      await setSetting("connections", [...$state.snapshot(settings.connections), connection]);
      announce(t("connections.connected", { workspace: connection.label }));
      fresh = connection.id;
      adding = false;
      token = "";
    } catch (e) {
      // A token Notion refuses is not kept.
      await invoke("secret_delete", { account: account(connection) }).catch(() => {});
      error = errorText(e, "notion");
    } finally {
      busy = false;
    }
  }
</script>

<section class="connections" aria-labelledby="connections-title">
  <h2 id="connections-title">{t("connections.title")}</h2>
  <p class="text-secondary">{t("connections.intro")}</p>

  {#each settings.connections as connection (connection.id)}
    <NotionConnection {connection} startAdding={fresh === connection.id} />
  {:else}
    {#if !adding}<p class="text-secondary">{t("connections.none")}</p>{/if}
  {/each}

  {#if adding}
    <form class="group" onsubmit={connect} aria-labelledby="new-connection-title">
      <h3 id="new-connection-title">{t("connections.notion.title")}</h3>

      <div class="step">
        <h4>{t("connections.notion.step1")}</h4>
        <p class="field__hint">{t("connections.notion.step1Text")}</p>
        <button class="button" type="button" onclick={() => void openUrl(NOTION_INTEGRATIONS_URL)}>
          {t("connections.notion.openIntegrations")}
        </button>
      </div>

      <div class="step">
        <h4>{t("connections.notion.step2")}</h4>
        <div class="field">
          <label class="field__label" for="new-token">{t("connections.notion.token")}</label>
          <input id="new-token" type="password" autocomplete="off" spellcheck="false" placeholder="ntn_…" bind:value={token} />
        </div>
        <div class="field">
          <label class="field__label" for="new-label">{t("connections.label")}</label>
          <input id="new-label" type="text" maxlength="80" aria-describedby="new-label-hint" bind:value={label} />
          <p class="field__hint" id="new-label-hint">{t("connections.labelHint")}</p>
        </div>
      </div>

      {#if busy}<p role="status">{t("connections.checking")}</p>{/if}
      {#if error}<p role="alert" class="error">{error}</p>{/if}

      <div class="actions">
        <button class="button" type="button" disabled={busy} onclick={() => (adding = false)}>{t("connections.cancel")}</button>
        <button class="button button--primary" type="submit" disabled={busy || token.trim() === ""}>
          {t("connections.notion.connect")}
        </button>
      </div>
    </form>
  {:else}
    <button class="button add" type="button" onclick={startAdding}>{t("connections.add")}</button>
  {/if}
</section>

<style>
  .connections {
    display: grid;
    gap: var(--space-3);
  }

  .group {
    display: grid;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
  }

  h3,
  h4 {
    margin: 0;
    font-size: var(--font-size-md);
  }

  h4 {
    font-weight: var(--font-weight-semibold);
  }

  .step {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }

  .step .field,
  .step input {
    justify-self: stretch;
    width: 100%;
  }

  p {
    margin: 0;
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

  .add {
    justify-self: start;
  }
</style>
