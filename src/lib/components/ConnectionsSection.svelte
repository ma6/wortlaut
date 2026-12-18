<script lang="ts">
  // Settings › Connections (#75, #79), built like the macOS System Settings:
  // a list of grouped rows, and a click opens the detail in the same place,
  // with "‹ Back" on top. No window in the window, no new window.
  import { onMount } from "svelte";
  import { t } from "$lib/i18n/index.svelte";
  import { settings } from "$lib/settings.svelte";
  import { connections } from "$lib/export/remote/connections.svelte";
  import { serviceName } from "$lib/export/remote/send.svelte";
  import AddConnectionPage from "./connections/AddConnectionPage.svelte";
  import AddTargetPage from "./connections/AddTargetPage.svelte";
  import ConnectionPage from "./connections/ConnectionPage.svelte";
  import TargetPage from "./connections/TargetPage.svelte";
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

  /** Escape goes one page back, unless a field is being edited. */
  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || view.name === "list") return;
    const el = event.target as HTMLElement;
    if (el.matches("input, select, textarea") && (el as HTMLInputElement).value) return;
    event.preventDefault();
    back();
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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="connections" aria-labelledby="connections-title" {onkeydown}>
  {#key viewKey}
  <div class="page" class:page--forward={direction === "forward"} class:page--back={direction === "back"}>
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
  </div>
  {/key}
</section>

<style>
  .connections {
    overflow-x: clip;
  }

  .page {
    display: grid;
    gap: var(--space-3);
  }

  .page--forward,
  .page--back {
    animation: var(--duration-page) var(--easing) both;
  }

  /* Forward slides in from the right, back from the left; the tokens turn
     this off with prefers-reduced-motion. */
  .page--forward {
    animation-name: from-right;
  }

  .page--back {
    animation-name: from-left;
  }

  @keyframes from-right {
    from {
      opacity: 0;
      transform: translateX(calc(1.5 * var(--space-6)));
    }
  }

  @keyframes from-left {
    from {
      opacity: 0;
      transform: translateX(calc(-1.5 * var(--space-6)));
    }
  }

  h2 {
    margin: 0;
  }

  h2:focus {
    outline: none;
  }

  .start {
    justify-self: start;
  }

  .connections :global(p) {
    margin: 0;
  }

  .connections :global(.error) {
    color: var(--status-error);
  }

  .connections :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  /* Grouped rows as in the macOS System Settings. */
  .connections :global(.rows) {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
    overflow: hidden;
  }

  .connections :global(.rows > li + li),
  .connections :global(.rows > .row + .row) {
    border-top: var(--border-width) solid var(--separator);
  }

  .connections :global(.row) {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--control-height) + var(--space-3));
    padding: var(--space-1) var(--space-4);
  }

  .connections :global(.row > label) {
    flex: 0 0 auto;
    min-width: 9rem;
  }

  .connections :global(.row > input),
  .connections :global(.row > select) {
    flex: 1 1 auto;
    min-width: 0;
  }

  .connections :global(.row--link) {
    width: 100%;
    border: 0;
    background: none;
    font: inherit;
    color: var(--text);
    text-align: left;
    cursor: default;
  }

  .connections :global(.row--link) {
    transition: background var(--duration-fast) var(--easing);
  }

  .connections :global(.row--link:hover),
  .connections :global(.row--link:active) {
    background: var(--surface-sunken);
  }

  .connections :global(.row--link .chevron) {
    transition: transform var(--duration-fast) var(--easing);
  }

  .connections :global(.row--link:hover .chevron) {
    transform: translateX(2px);
  }

  .connections :global(.row__label) {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .connections :global(.row__meta) {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .connections :global(.row__meta--failed) {
    color: var(--status-error);
  }

  .connections :global(.chevron) {
    font-size: var(--font-size-lg);
    color: var(--text-secondary);
  }
</style>
