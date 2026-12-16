<script lang="ts">
  // All open uncertain words while reviewing (#58), the same wording grouped,
  // frequent ones first. A word that comes up again and again stands out at
  // the top: a case for correcting all at once and the glossary (#59).
  import { t } from "$lib/i18n/index.svelte";
  import type { Review } from "$lib/review/review.svelte";

  let { review }: { review: Review } = $props();
</script>

<section class="list" aria-labelledby="review-list-title">
  <h2 id="review-list-title">{t("review.list.title")}</h2>
  <p class="text-secondary small">{t("review.left", { left: review.spans.length, total: review.total })}</p>
  <p class="text-secondary small">{t("review.list.hint")}</p>
  <ul>
    {#each review.groups as group (group.key)}
      {@const current = review.index !== null && group.indices.includes(review.index)}
      <li>
        <button
          class="group"
          class:group--current={current}
          type="button"
          aria-current={current ? "true" : undefined}
          aria-label={t("review.list.goTo", { word: group.text, count: group.indices.length })}
          onclick={() => review.show(group.indices[0])}
        >
          <span class="group__word">{group.text}</span>
          <span class="group__count text-secondary">{t("review.list.count", { count: group.indices.length })}</span>
        </button>
      </li>
    {/each}
  </ul>
</section>

<style>
  .list {
    display: grid;
    gap: var(--space-2);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .small {
    margin: 0;
    font-size: var(--font-size-sm);
  }

  ul {
    display: grid;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .group {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-1) var(--space-2);
    border: var(--border-width) solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
  }

  .group:hover {
    background: color-mix(in srgb, var(--text) 8%, transparent);
  }

  .group--current {
    border-color: var(--accent-ink);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .group__word {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group__count {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
</style>
