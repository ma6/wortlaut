<script lang="ts">
  // Settings › Connections (#75, #79), built like the macOS System Settings
  // (`DrillDown`): a list of grouped rows, and a click opens the detail in
  // the same place, with "‹ Back" on top.
  import { onMount } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { settings } from "$lib/settings.svelte";
  import { connections } from "$lib/export/remote/connections.svelte";
  import { serviceName } from "$lib/export/remote/send.svelte";
  import AddConnectionPage from "./connections/AddConnectionPage.svelte";
  import AddTargetPage from "./connections/AddTargetPage.svelte";
  import ConnectionPage from "./connections/ConnectionPage.svelte";
  import TargetPage from "./connections/TargetPage.svelte";
  import DrillDown from "./settings/DrillDown.svelte";
  import { statusText } from "./connections/status";

  type View =
    | { name: "list" }
    | { name: "connection"; id: string }
    | { name: "target"; id: string }
    | { name: "addConnection" }
    | { name: "addTarget"; id: string; fresh: boolean };

  let view = $state<View>({ name: "list" });
  /** Which way the next page slides in, as in the System Settings. */
  /** Null on the first page: opening the section does not slide. */
  let direction = $state<"forward" | "back" | null>(null);
  const viewKey = $derived(JSON.stringify(view));

  function go(next: View): void {
    direction = "forward";
    view = next;
  }
  let listHeading: HTMLHeadingElement | undefined = $state();

  const connectionOf = (id: string) => settings.connections.find((c) => c.id === id) ?? null;
  const target = $derived.by(() => {
    const v = view;
    return v.name === "target" ? (settings.targets.find((x) => x.id === v.id) ?? null) : null;
  });

  onMount(() => {
    for (const c of settings.connections) if (!connections.status[c.id]) void connections.check(c);
  });

  function toList(): void {
    direction = "back";
    view = { name: "list" };
    queueMicrotask(() => listHeading?.focus());
  }

  function back(): void {
    direction = "back";
    if (view.name === "target") {
      const x = target;
      view = x ? { name: "connection", id: x.connection } : { name: "list" };
    } else if (view.name === "addTarget") {
      view = { name: "connection", id: view.id };
    } else {
      toList();
    }
  }
</script>

<DrillDown key={viewKey} {direction} atRoot={view.name === "list"} onback={back} label="connections-title">
  {#if view.name === "list"}
    <h2 id="connections-title" bind:this={listHeading} tabindex="-1">{t("connections.title")}</h2>
    <p class="text-secondary">{t("connections.intro")}</p>

    {#if settings.connections.length > 0}
      <ul class="rows" aria-label={t("connections.title")}>
        {#each settings.connections as c (c.id)}
          {@const status = connections.status[c.id]}
          <li>
            <button class="row row--link" type="button" onclick={() => go({ name: "connection", id: c.id })}>
              <span class="row__label">{c.label}</span>
              <span class="row__meta" class:row__meta--failed={status?.name === "failed"}>
                {serviceName(c.kind)} · {statusText(status)}
              </span>
              <span class="chevron" aria-hidden="true">›</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-secondary">{t("connections.none")}</p>
    {/if}
    <button class="button start" type="button" onclick={() => go({ name: "addConnection" })}>{t("connections.add")}</button>
  {:else if view.name === "addConnection"}
    <AddConnectionPage onback={toList} onconnected={(c) => go({ name: "addTarget", id: c.id, fresh: true })} />
  {:else if view.name === "connection"}
    {@const c = connectionOf(view.id)}
    {#if c}
      <ConnectionPage
        connection={c}
        onback={toList}
        onopentarget={(x) => go({ name: "target", id: x.id })}
        onaddtarget={() => go({ name: "addTarget", id: c.id, fresh: false })}
      />
    {/if}
  {:else if view.name === "addTarget"}
    {@const c = connectionOf(view.id)}
    {#if c}
      {@const id = c.id}
      <AddTargetPage connection={c} fresh={view.fresh} onback={back} ondone={() => { direction = "back"; view = { name: "connection", id }; }} />
    {/if}
  {:else if view.name === "target" && target}
    {@const c = connectionOf(target.connection)}
    {#if c}<TargetPage {target} connection={c} onback={back} />{/if}
  {/if}
</DrillDown>
