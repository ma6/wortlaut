<script lang="ts">
  // Transcribes the turns at the cursor or in the selection again, in a
  // language you choose (#60): for a passage the detection missed. The turns
  // are cut out of the recording by their timestamps; heads stay, the texts
  // are replaced as one step that ⌘Z takes back.
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { announce } from "$lib/announcer.svelte";
  import type { DocumentSession } from "$lib/document/session.svelte";
  import {
    replaceTurnTexts,
    timeRange,
    turnSpans,
    wordsPerTurn,
    type PassageTarget,
  } from "$lib/document/retranscribe";
  import { renderTurnText } from "$lib/export/turntext";
  import type { Token } from "$lib/export/fillers";
  import { formatPercent, formatTimestamp, parseTimestamp } from "$lib/format";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { languageName } from "$lib/import/text";
  import type { PreparedAudio } from "$lib/import/types";
  import { player } from "$lib/playback/player.svelte";
  import { settings } from "$lib/settings.svelte";
  import { buildPrompt } from "$lib/transcribe/prompt";
  import type { Replacement } from "$lib/transcribe/replace";
  import { cleanTranscript } from "$lib/transcribe/clean";
  import { toTranscribeError, transcribeErrorMessage } from "$lib/transcribe/text";
  import type { Transcript, TranscribeProgress } from "$lib/transcribe/types";

  interface Props {
    session: DocumentSession;
    target: () => PassageTarget | undefined;
    /** Model and replacements of the profile, if the transcript names no model. */
    model: string;
    replacements: readonly Replacement[];
  }

  let { session, target, model, replacements }: Props = $props();

  let dialog: HTMLDialogElement;
  let language = $state("");
  let turns = $state<[number, number] | null>(null);
  let range = $state<{ start: number; end: number } | null>(null);
  let busy = $state(false);
  let ratio = $state(0);
  let error = $state<string | null>(null);

  const languages = $derived(settings.inputLanguages);

  /** Opens for the turns at the cursor or in the selection. */
  export function open(): void {
    error = null;
    const text = target();
    const body = text?.current();
    turns = text?.selectedTurns() ?? null;
    const spans = body ? turnSpans(body) : [];
    range = turns ? timeRange(spans, turns[0], turns[1], parseTimestamp(session.meta.duration ?? "")) : null;
    if (!languages.includes(language)) language = languages.find((l) => l !== session.meta.language) ?? languages[0];
    dialog.showModal();
  }

  async function run(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const text = target();
    const body = text?.current();
    if (busy || !text || !body || !turns || !range) return;
    busy = true;
    ratio = 0;
    error = null;
    const stop = await listen<TranscribeProgress>("transcribe://progress", (e) => (ratio = e.payload.ratio));
    let wav: string | null = null;
    const used = session.meta.model ?? model;
    try {
      const recording = await player.locate();
      if (!recording) {
        error = t("retranscribe.noRecording");
        return;
      }
      const prepared = await invoke<PreparedAudio>("prepare_audio", {
        source: { location: { kind: "file", value: recording }, track: 0, speaker: null },
      });
      wav = prepared.wavPath;
      const aids = session.transcriptionSettings();
      const prompt = buildPrompt(aids.mode, aids.glossary, language);
      const transcript = cleanTranscript(
        await invoke<Transcript>("transcribe_regions", {
          wavPath: wav,
          regions: [{ ...range, language, prompt }],
          model: used,
        }),
        { replacements, locale: i18n.locale },
      );
      const words: Token[] = transcript.segments.flatMap((s) =>
        s.words.length > 0 ? s.words : [{ text: s.text.trim(), start: s.start, end: s.end, probability: 1 }],
      );
      const spans = turnSpans(body);
      const groups = wordsPerTurn(words, spans, turns[0], turns[1]);
      const texts = groups.map((group, k) =>
        renderTurnText(group, aids, language, k === 0 ? null : (groups[k - 1].at(-1)?.end ?? null)),
      );
      text.replaceBody(replaceTurnTexts(body, spans, turns[0], texts));
      session.addLanguage(language);
      dialog.close();
      announce(t("retranscribe.done", { language: languageName(language, i18n.locale) }));
    } catch (e) {
      const te = toTranscribeError(e);
      if (te.code !== "cancelled") error = transcribeErrorMessage(te, used, i18n.locale);
    } finally {
      stop();
      busy = false;
      if (wav) void invoke("discard_audio", { path: wav }).catch(() => {});
    }
  }

  function cancel(): void {
    if (busy) void invoke("cancel_transcription");
    else dialog.close();
  }

  const count = $derived(turns ? turns[1] - turns[0] + 1 : 0);
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="retranscribe-title"
  oncancel={(e) => {
    if (busy) e.preventDefault();
  }}
>
  <form onsubmit={run}>
    <h2 id="retranscribe-title">{t("retranscribe.title")}</h2>
    {#if range}
      <p>
        {t("retranscribe.intro", { count })}
        <span class="mono">{formatTimestamp(range.start)}–{formatTimestamp(range.end)}</span>
      </p>
      <div class="field">
        <label class="field__label" for="retranscribe-language">{t("retranscribe.language")}</label>
        <select id="retranscribe-language" bind:value={language} disabled={busy}>
          {#each languages as code (code)}
            <option value={code}>{languageName(code, i18n.locale)}</option>
          {/each}
        </select>
        <p class="field__hint">{t("retranscribe.hint")}</p>
      </div>
      {#if busy}
        <p role="status">{t("retranscribe.running", { percent: formatPercent(ratio, i18n.locale) })}</p>
        <progress max="1" value={ratio === 0 ? undefined : ratio} aria-label={t("retranscribe.title")}></progress>
      {/if}
    {:else}
      <p>{t("retranscribe.noTurn")}</p>
    {/if}
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <div class="actions">
      <button class="button" type="button" onclick={cancel}>{busy ? t("retranscribe.stop") : t("retranscribe.cancel")}</button>
      {#if range}
        <button class="button button--primary" type="submit" disabled={busy || !language}>{t("retranscribe.run")}</button>
      {/if}
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(28rem, calc(100vw - 2 * var(--space-5)));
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

  progress {
    width: 100%;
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
</style>
