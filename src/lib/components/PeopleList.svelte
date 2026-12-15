<script lang="ts">
  // People of a transcript: voice sample, name, role and talk share.
  // Renaming only changes the display and the export, never the transcription.
  // With mixed languages (#27) each person also has a language; changing it
  // transcribes that person's parts again.
  import { onDestroy } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { formatPercent, formatTimestamp } from "$lib/format";
  import { languageOptions } from "$lib/languages";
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
    /** Languages to choose from; the column only shows with mixed languages. */
    languages?: readonly string[];
    onlanguage?: (speaker: number, language: string) => void;
    /** A language change being transcribed again. */
    relanguage?: { speaker: number; ratio: number } | null;
    oncancelrelanguage?: () => void;
  }

  let {
    people,
    merged,
    wavPath,
    durationSeconds,
    suggestions,
    onname,
    onrole,
    languages = [],
    onlanguage,
    relanguage = null,
    oncancelrelanguage,
  }: Props = $props();

  const withLanguages = $derived(onlanguage !== undefined && people.some((p) => p.language));

  /** The input languages, plus the person's own if it is not one of them. */
  function languageChoices(own: string | null | undefined) {
    const codes = own && !languages.includes(own) ? [...languages, own] : [...languages];
    return languageOptions(codes, i18n.locale);
  }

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
        {#if withLanguages}
          <th scope="col">{t("people.language")}</th>
        {/if}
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
          {#if withLanguages}
            <td>
              {#if person.language}
                <select
                  aria-label={t("people.languageOf", { name: who })}
                  value={person.language}
                  disabled={relanguage !== null}
                  onchange={(e) => onlanguage?.(person.speaker, e.currentTarget.value)}
                >
                  {#each languageChoices(person.language) as option (option.code)}
                    <option value={option.code}>{option.name}</option>
                  {/each}
                </select>
              {/if}
            </td>
          {/if}
          <td class="share">
            {formatPercent(durationSeconds > 0 ? time / durationSeconds : 0, i18n.locale)}
            <span class="text-secondary mono">· {formatTimestamp(time)}</span>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if relanguage}
    <div class="relanguage">
      <label for="people-relanguage">
        {t("people.relanguaging", { percent: formatPercent(relanguage.ratio, i18n.locale) })}
      </label>
      <progress id="people-relanguage" max="1" value={relanguage.ratio}></progress>
      <button class="button" type="button" onclick={() => oncancelrelanguage?.()}>{t("people.relanguageCancel")}</button>
    </div>
  {/if}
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

  .relanguage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .relanguage progress {
    flex: 1 1 8rem;
  }
</style>
