<script lang="ts">
  // Playback bar under the transcript text (#25). The menu "Playback" and its
  // shortcuts do the same; the state is announced in words.
  import { formatTimestamp } from "$lib/format";
  import { t } from "$lib/i18n/index.svelte";
  import { formatRate, player, SKIP_SECONDS } from "$lib/playback/player.svelte";
  import { i18n } from "$lib/i18n/index.svelte";
  import { PLAYBACK_RATES } from "$lib/settings.svelte";
  import { detectPlatform } from "$lib/platform";

  let audio: HTMLAudioElement;

  $effect(() => player.attach(audio));

  // The same keys as in the menu "Playback" (menu.rs).
  const mac = detectPlatform() === "macos";
  const keys = (key: string) => (mac ? `⌥⌘${key}` : `Ctrl+Alt+${key}`);
  const tip = (label: string, key: string) => `${label} (${keys(key)})`;
  const playLabel = $derived(player.playing ? t("playback.pause") : t("playback.play"));
</script>

<!-- svelte-ignore a11y_media_has_caption -->
<audio bind:this={audio} preload="auto"></audio>

{#if player.available}
  <div class="bar player" role="group" aria-label={t("playback.label")}>
    <button
      class="button"
      type="button"
      disabled={!player.visible}
      aria-label={t("playback.back", { seconds: SKIP_SECONDS })}
      title={tip(t("playback.back", { seconds: SKIP_SECONDS }), "←")}
      onclick={() => player.skip(-SKIP_SECONDS)}>−{SKIP_SECONDS}</button
    >
    <button
      class="button play"
      type="button"
      aria-label={playLabel}
      title={`${tip(playLabel, "P")}, ${t("playback.space")}`}
      onclick={() => void player.toggle()}>{player.playing ? "❚❚" : "▶"}</button
    >
    <button
      class="button"
      type="button"
      disabled={!player.visible}
      aria-label={t("playback.forward", { seconds: SKIP_SECONDS })}
      title={tip(t("playback.forward", { seconds: SKIP_SECONDS }), "→")}
      onclick={() => player.skip(SKIP_SECONDS)}>+{SKIP_SECONDS}</button
    >
    <button
      class="button"
      type="button"
      title={tip(t("playback.here"), mac ? "↩" : "Enter")}
      onclick={() => void player.action("here")}>{t("playback.here")}</button
    >
    <p class="time mono">
      {formatTimestamp(player.current)}{#if player.duration !== null}<span class="text-secondary">
          / {formatTimestamp(player.duration)}</span
        >{/if}
    </p>
    <select
      class="rate"
      aria-label={t("playback.rate")}
      title={`${t("playback.rate")} (${keys(".")} / ${keys(",")})`}
      value={player.rate}
      onchange={(e) => player.setRate(Number(e.currentTarget.value))}
    >
      {#each PLAYBACK_RATES as rate (rate)}
        <option value={rate}>{formatRate(rate, i18n.locale)}</option>
      {/each}
    </select>
    <p class="name text-secondary" title={player.name}>
      {#if player.error}<span role="alert">{player.error}</span>
      {:else if player.loading}{t("playback.preparing")}
      {:else if player.visible}{player.name}
      {:else}{player.sourceName}{/if}
    </p>
    {#if player.visible}
      <button
        class="close"
        type="button"
        aria-label={t("playback.close")}
        title={t("playback.close")}
        onclick={() => void player.close()}>×</button
      >
    {/if}
  </div>
{/if}

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-5);
    border-top: var(--border-width) solid var(--separator);
    background: var(--surface-sunken);
  }

  .play {
    min-width: 2.75rem;
  }

  .time {
    margin: 0 var(--space-2);
    font-variant-numeric: tabular-nums;
  }

  .rate {
    font-variant-numeric: tabular-nums;
  }

  .name {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-sm);
  }

  .close {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
  }

  .close:hover {
    color: var(--text);
    background: color-mix(in srgb, var(--text) 10%, transparent);
  }
</style>
