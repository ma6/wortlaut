<script lang="ts">
  // Head of a subpage in the settings (#79, #80), as in the macOS
  // System Settings: "‹ Back" and the title. The title takes the focus, so
  // keyboard and VoiceOver users land on the new page.
  import { onMount, type Snippet } from "svelte";

  let {
    back,
    title,
    onback,
    actions,
    aside,
  }: {
    back: string;
    title: string;
    onback: () => void;
    /** Next to the title. */
    actions?: Snippet;
    /** Right-aligned on the height of "‹ Back". */
    aside?: Snippet;
  } = $props();

  let heading: HTMLHeadingElement;
  onMount(() => heading.focus());
</script>

<div class="page-head">
  <div class="back-row">
    <button class="back" type="button" onclick={onback}><span aria-hidden="true">‹</span> {back}</button>
    {#if aside}{@render aside()}{/if}
  </div>
  <div class="title-row">
    <h2 bind:this={heading} tabindex="-1">{title}</h2>
    {#if actions}{@render actions()}{/if}
  </div>
</div>

<style>
  .page-head {
    display: grid;
    gap: var(--space-1);
  }

  .back-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--control-height);
  }

  .back {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--accent-ink);
    cursor: default;
  }

  .back span {
    font-size: var(--font-size-lg);
    line-height: 1;
  }

  .title-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  h2:focus {
    outline: none;
  }
</style>
