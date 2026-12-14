<script lang="ts">
  // People of a transcript: voice sample, name, role and talk share.
  // Renaming only changes the display and the export, never the transcription.
  import { onDestroy } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent, formatTimestamp } from "$lib/format";
  import { announce } from "$lib/announcer.svelte";
  import { ROLES, type Person, type Role } from "$lib/export/people";
  import type { Merged } from "$lib/transcribe/types";
  import type { NameSuggestion } from "$lib/names/detect";
  import NameHint from "./NameHint.svelte";

  interface Props {
    people: Person[];
    merged: Merged;
    wavPath: string;
    durationSeconds: number;
    /** Names found in the interview (#34), per speaker. */
    suggestions?: Map<number, NameSuggestion>;
    onname: (speaker: number, name: string) => void;
    onrole: (speaker: number, role: Role | null) => void;
  }

  let { people, merged, wavPath, durationSeconds, suggestions, onname, onrole }: Props = $props();

  /** Only for empty fields, and not for a name someone else already has. */
  function suggestionFor(speaker: number, name: string): NameSuggestion | undefined {
    if (name.trim()) return undefined;
    const s = suggestions?.get(speaker);
    if (!s || people.some((p) => p.name.trim() === s.name)) return undefined;
    return s;
  }

  /** Matches SAMPLE_SECONDS in document.rs. */
  const SAMPLE_SECONDS = 8;

  let playing = $state<number | null>(null);
  let audio: HTMLAudioElement | null = null;
  let url: string | null = null;

  function label(speaker: number): string {
    return t("transcribe.speakers.person", { number: speaker + 1 });
  }

  function seconds(speaker: number): number {
    return merged.speakers.find((s) => s.speaker === speaker)?.seconds ?? 0;
  }

  function stop(): void {
    audio?.pause();
    audio = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
    playing = null;
  }

  /** Plays the beginning of the person's longest turn. */
  async function toggleSample(speaker: number): Promise<void> {
    const wasPlaying = playing;
    stop();
    if (wasPlaying === speaker) return;
    const turns = merged.turns.filter((turn) => turn.speaker === speaker);
    if (turns.length === 0) return;
    const longest = turns.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    playing = speaker;
    try {
      const bytes = await invoke<ArrayBuffer>("speaker_sample", {
        wavPath,
        start: longest.start,
        end: Math.min(longest.end, longest.start + SAMPLE_SECONDS),
      });
      if (playing !== speaker) return;
      url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      audio = new Audio(url);
      audio.onended = () => {
        if (playing === speaker) stop();
      };
      await audio.play();
    } catch {
      if (playing === speaker) stop();
      announce(t("people.sampleFailed"));
    }
  }

  onDestroy(stop);
</script>

<section class="people" aria-labelledby="people-title">
  <h2 id="people-title">{t("people.title")}</h2>
  <p class="text-secondary hint" id="people-hint">{t("people.hint")}</p>
  <table>
    <thead>
      <tr>
        <th scope="col">{t("people.person")}</th>
        <th scope="col"><span class="visually-hidden">{t("people.sample")}</span></th>
        <th scope="col">{t("people.name")}</th>
        <th scope="col">{t("people.role")}</th>
        <th scope="col">{t("people.talkShare")}</th>
      </tr>
    </thead>
    <tbody>
      {#each people as person (person.speaker)}
        {@const who = label(person.speaker)}
        {@const time = seconds(person.speaker)}
        <tr>
          <th scope="row">{who}</th>
          <td>
            <button
              class="button"
              type="button"
              aria-pressed={playing === person.speaker}
              aria-label={playing === person.speaker
                ? t("people.stopSampleOf", { name: who })
                : t("people.sampleOf", { name: who })}
              onclick={() => toggleSample(person.speaker)}
            >
              {playing === person.speaker ? t("people.stopSample") : t("people.sample")}
            </button>
          </td>
          <td>
            <input
              type="text"
              autocomplete="off"
              spellcheck="false"
              placeholder={who}
              aria-label={t("people.nameOf", { name: who })}
              aria-describedby="people-hint"
              value={person.name}
              oninput={(e) => onname(person.speaker, e.currentTarget.value)}
            />
            {#if suggestionFor(person.speaker, person.name)}
              {@const suggestion = suggestionFor(person.speaker, person.name)!}
              <NameHint {suggestion} {who} ontake={(name) => onname(person.speaker, name)} />
            {/if}
          </td>
          <td>
            <select
              aria-label={t("people.roleOf", { name: who })}
              value={person.role ?? ""}
              onchange={(e) => onrole(person.speaker, (e.currentTarget.value || null) as Role | null)}
            >
              {#each ROLES as role (role)}
                <option value={role}>{t(`people.roles.${role}`)}</option>
              {/each}
              <option value="">{t("people.roles.none")}</option>
            </select>
          </td>
          <td class="share">
            {formatPercent(durationSeconds > 0 ? time / durationSeconds : 0, i18n.locale)}
            <span class="text-secondary mono">· {formatTimestamp(time)}</span>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .people {
    display: grid;
    gap: var(--space-2);
    max-width: var(--measure);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .hint {
    font-size: var(--font-size-sm);
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    padding: var(--space-1) var(--space-2) var(--space-1) 0;
    text-align: left;
    vertical-align: middle;
  }

  thead th {
    font-weight: var(--font-weight-regular);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  tbody th {
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  input,
  select {
    width: 100%;
  }

  .share {
    white-space: nowrap;
  }
</style>
