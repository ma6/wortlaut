<script lang="ts">
  // Saving a passage as a clip (#103). Times within a turn are estimated, so
  // start and end can be heard and moved before saving. The clip holds the
  // real voices (and faces), which the dialog says plainly.
  import { invoke } from "@tauri-apps/api/core";
  import { save as saveDialog } from "@tauri-apps/plugin-dialog";
  import { announce } from "$lib/announcer.svelte";
  import { formatNumber } from "$lib/format";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { fileName } from "$lib/import/text";
  import { player } from "$lib/playback/player.svelte";
  import { clipPath, formatClipTime, NUDGE_SECONDS, parseClipTime } from "$lib/playback/clip";

  interface Props {
    /** The transcript, for the clip's name and place. */
    mdPath: string;
    /** After saving: where the clip is. */
    onsaved: (path: string) => void;
  }

  let { mdPath, onsaved }: Props = $props();

  /** Listening to the start or end plays this long. */
  const LISTEN_SECONDS = 3;

  let dialog: HTMLDialogElement;
  let recording = "";
  let duration: number | null = null;
  let start = $state(0);
  let end = $state(0);
  let startText = $state("");
  let endText = $state("");
  let hasVideo = $state(false);
  let video = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);

  const length = $derived(end - start);
  const valid = $derived(length > 0);

  export function open(options: {
    recording: string;
    start: number;
    end: number;
    duration: number | null;
    hasVideo: boolean;
  }): void {
    recording = options.recording;
    duration = options.duration;
    setStart(options.start);
    setEnd(options.end);
    hasVideo = options.hasVideo;
    video = false;
    error = null;
    saving = false;
    dialog.showModal();
  }

  function clamp(seconds: number): number {
    return Math.min(duration ?? Number.POSITIVE_INFINITY, Math.max(0, seconds));
  }

  function setStart(seconds: number): void {
    start = clamp(seconds);
    startText = formatClipTime(start);
  }

  function setEnd(seconds: number): void {
    end = clamp(seconds);
    endText = formatClipTime(end);
  }

  /** A typed time counts when it can be read; otherwise the field shows the last good one. */
  function typed(which: "start" | "end", text: string): void {
    const seconds = parseClipTime(text);
    if (which === "start") setStart(seconds ?? start);
    else setEnd(seconds ?? end);
  }

  function listen(which: "start" | "end"): void {
    if (!valid) return;
    if (which === "start") void player.playRange(start, Math.min(end, start + LISTEN_SECONDS));
    else void player.playRange(Math.max(start, end - LISTEN_SECONDS), end);
  }

  async function saveClip(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!valid || saving) return;
    error = null;
    const chosen = await saveDialog({
      defaultPath: clipPath(mdPath, start, video),
      filters: [{ name: t(video ? "clip.filterVideo" : "clip.filterAudio"), extensions: [video ? "mp4" : "m4a"] }],
    });
    if (!chosen) return;
    const ext = video ? ".mp4" : ".m4a";
    const output = chosen.toLowerCase().endsWith(ext) ? chosen : `${chosen}${ext}`;
    saving = true;
    announce(t("clip.saving"));
    try {
      await invoke("save_clip", { recording, start, end, video, output });
      dialog.close();
      onsaved(output);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      error = code === "videoUnavailable" ? t("clip.videoUnavailable") : t("clip.failed");
      announce(error);
    } finally {
      saving = false;
    }
  }

  const seconds = (value: number) => `${formatNumber(value, i18n.locale, 1)}\u202fs`;
</script>

<dialog bind:this={dialog} aria-labelledby="clip-title" onclose={() => player.playing && void player.toggle()}>
  <form onsubmit={saveClip}>
    <h2 id="clip-title">{t("clip.title")}</h2>
    <p class="text-secondary small">{t("clip.estimated")}</p>

    {#each [["start", startText], ["end", endText]] as const as [which, text] (which)}
      <div class="row">
        <label class="field__label" for="clip-{which}">{t(`clip.${which}`)}</label>
        <input
          id="clip-{which}"
          class="mono time"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          spellcheck="false"
          value={text}
          onchange={(e) => typed(which, e.currentTarget.value)}
        />
        <button
          class="button"
          type="button"
          aria-label={t(`clip.${which}Earlier`, { seconds: seconds(NUDGE_SECONDS) })}
          title={t(`clip.${which}Earlier`, { seconds: seconds(NUDGE_SECONDS) })}
          onclick={() => (which === "start" ? setStart(start - NUDGE_SECONDS) : setEnd(end - NUDGE_SECONDS))}
          >−{formatNumber(NUDGE_SECONDS, i18n.locale, 1)}</button
        >
        <button
          class="button"
          type="button"
          aria-label={t(`clip.${which}Later`, { seconds: seconds(NUDGE_SECONDS) })}
          title={t(`clip.${which}Later`, { seconds: seconds(NUDGE_SECONDS) })}
          onclick={() => (which === "start" ? setStart(start + NUDGE_SECONDS) : setEnd(end + NUDGE_SECONDS))}
          >+{formatNumber(NUDGE_SECONDS, i18n.locale, 1)}</button
        >
        <button class="button" type="button" disabled={!valid} onclick={() => listen(which)}
          >{t(`clip.listen${which === "start" ? "Start" : "End"}`)}</button
        >
      </div>
    {/each}

    <p class="small" role="status">
      {valid ? t("clip.length", { length: seconds(length) }) : t("clip.invalid")}
    </p>

    {#if hasVideo}
      <fieldset class="kind">
        <legend class="field__label">{t("clip.kind")}</legend>
        <label><input type="radio" name="clip-kind" value={false} bind:group={video} /> {t("clip.audio")}</label>
        <label><input type="radio" name="clip-kind" value={true} bind:group={video} /> {t("clip.video")}</label>
      </fieldset>
    {/if}

    <p class="notice notice--info">{t(video ? "clip.realFaces" : "clip.realVoices")}</p>

    {#if error}
      <p class="notice notice--error" role="alert">{error}</p>
    {/if}

    <div class="actions">
      <button class="button" type="button" onclick={() => dialog.close()}>{t("clip.cancel")}</button>
      <button class="button button--primary" type="submit" disabled={!valid || saving}
        >{saving ? t("clip.saving") : t("clip.save")}</button
      >
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(34rem, calc(100vw - 2 * var(--space-5)));
    padding: var(--space-5);
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    color: var(--text);
  }

  dialog::backdrop {
    background: color-mix(in srgb, black 30%, transparent);
  }

  form {
    display: grid;
    gap: var(--space-3);
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  p {
    margin: 0;
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .row .field__label {
    min-width: 4rem;
  }

  .time {
    width: 8rem;
    font-variant-numeric: tabular-nums;
  }

  .kind {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    margin: 0;
    padding: 0;
    border: 0;
  }

  .kind legend {
    margin-bottom: var(--space-1);
  }

  .kind label {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .notice {
    padding: var(--space-3) var(--space-4);
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-lg);
    background: var(--surface-sunken);
  }

  .notice--error {
    border-color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
