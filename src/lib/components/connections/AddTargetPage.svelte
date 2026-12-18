<script lang="ts">
  // Add a target to a connection (#79); right after connecting, too.
  import { announce } from "$lib/announcer.svelte";
  import { t } from "$lib/i18n/index.svelte";
  import type { Connection, Target } from "$lib/export/remote/targets";
  import PageHeader from "../settings/PageHeader.svelte";
  import ConfluenceTargetForm from "./ConfluenceTargetForm.svelte";
  import TargetForm from "./TargetForm.svelte";

  let {
    connection,
    fresh = false,
    onback,
    ondone,
  }: { connection: Connection; fresh?: boolean; onback: () => void; ondone: (x: Target) => void } = $props();

  function done(target: Target): void {
    announce(t("connections.targets.added", { name: target.label }));
    ondone(target);
  }
</script>

<PageHeader back={connection.label} title={t("connections.targets.addTitle")} {onback} />
{#if fresh}<p role="status">{t(`connections.connectedNext.${connection.kind}`, { name: connection.label })}</p>{/if}

{#if connection.kind === "notion"}
  <TargetForm {connection} cancelLabel={fresh ? t("connections.later") : t("connections.cancel")} oncancel={onback} ondone={done} />
{:else}
  <ConfluenceTargetForm
    {connection}
    cancelLabel={fresh ? t("connections.later") : t("connections.cancel")}
    oncancel={onback}
    ondone={done}
  />
{/if}
