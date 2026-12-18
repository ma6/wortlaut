<script lang="ts">
  // Pages in a settings section (#79, #80), as in the macOS System Settings:
  // a list of grouped rows, and a click opens the detail in the same place.
  // Forward slides in from the right, back from the left, opening the
  // section does not slide. Escape goes one page back unless a field with
  // text has the focus. Also holds the shared row styles.
  import type { Snippet } from "svelte";

  let {
    key,
    direction,
    atRoot,
    onback,
    label,
    children,
  }: {
    /** Changes with every page; a new key slides. */
    key: string;
    /** Null on the first page: no slide. */
    direction: "forward" | "back" | null;
    atRoot: boolean;
    onback: () => void;
    /** Id of the section's heading. */
    label: string;
    children: Snippet;
  } = $props();

  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || atRoot) return;
    const el = event.target as HTMLElement;
    if (el.matches("input, select, textarea") && (el as HTMLInputElement).value) return;
    event.preventDefault();
    onback();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="drill" aria-labelledby={label} {onkeydown}>
  {#key key}
    <div class="page" class:page--forward={direction === "forward"} class:page--back={direction === "back"}>
      {@render children()}
    </div>
  {/key}
</section>

<style>
  .drill {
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

  .drill :global(h2) {
    margin: 0;
  }

  .drill :global(h2:focus) {
    outline: none;
  }

  .drill :global(h3) {
    margin: var(--space-3) 0 0;
    font-size: var(--font-size-md);
  }

  .drill :global(.start) {
    justify-self: start;
  }

  .drill :global(.danger) {
    margin-top: var(--space-4);
    color: var(--status-error);
  }

  .drill :global(p) {
    margin: 0;
  }

  .drill :global(.error) {
    color: var(--status-error);
  }

  .drill :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  /* Grouped rows as in the macOS System Settings. */
  .drill :global(.rows) {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: 0 0 0 var(--border-width) var(--separator);
    overflow: hidden;
  }

  .drill :global(.rows > li + li),
  .drill :global(.rows > .row + .row) {
    border-top: var(--border-width) solid var(--separator);
  }

  .drill :global(.row) {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--control-height) + var(--space-3));
    padding: var(--space-1) var(--space-4);
  }

  .drill :global(.row > label) {
    flex: 0 0 auto;
    min-width: 9rem;
  }

  .drill :global(.row > input),
  .drill :global(.row > select) {
    flex: 1 1 auto;
    min-width: 0;
  }

  .drill :global(.row--link) {
    width: 100%;
    border: 0;
    background: none;
    font: inherit;
    color: var(--text);
    text-align: left;
    cursor: default;
  }

  .drill :global(.row--link) {
    transition: background var(--duration-fast) var(--easing);
  }

  .drill :global(.row--link:hover),
  .drill :global(.row--link:active) {
    background: var(--surface-sunken);
  }

  .drill :global(.row--link .chevron) {
    transition: transform var(--duration-fast) var(--easing);
  }

  .drill :global(.row--link:hover .chevron) {
    transform: translateX(2px);
  }

  .drill :global(.row__label) {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .drill :global(.row__meta) {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .drill :global(.row__meta--failed) {
    color: var(--status-error);
  }

  .drill :global(.chevron) {
    font-size: var(--font-size-lg);
    color: var(--text-secondary);
  }
</style>
