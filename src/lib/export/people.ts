// People in a transcript: names and roles given by the user, speaking time
// from the speaker separation (pure, unit-tested).

import { t, type Locale } from "../i18n/index.svelte";
import type { Merged } from "../transcribe/types";

/** Stable identifiers in the front matter; the UI shows them translated. */
export type Role = "moderator" | "participant" | "observer";
export const ROLES: readonly Role[] = ["moderator", "participant", "observer"];

export interface Person {
  /** Speaker number from the separation, 0-based. */
  speaker: number;
  /** As typed; empty means "Person n". */
  name: string;
  role: Role | null;
  /** Language of this person with mixed languages (#27). */
  language?: string | null;
}

/**
 * Roles by speaker number, from the profile (#13). Without one, whoever
 * speaks first moderates and everyone else takes part.
 */
export function defaultPeople(merged: Merged, roles: readonly (Role | null)[] = ["moderator"]): Person[] {
  return merged.speakers.map(({ speaker }) => ({
    speaker,
    name: "",
    role: speaker < roles.length ? roles[speaker] : "participant",
  }));
}

export function displayName(person: Person, locale: Locale): string {
  return person.name.trim() || t("transcribe.speakers.person", { number: person.speaker + 1 }, locale);
}

export interface Speaker {
  name: string;
  role: Role | null;
  language: string | null;
  talkSeconds: number;
  /** Share of the recording's duration, 0 to 1. */
  talkShare: number;
}

/**
 * One entry per distinct name, in order of first appearance. People with the
 * same name are one person: their speaking time adds up, the first role counts.
 */
export function speakers(people: readonly Person[], merged: Merged, durationSeconds: number, locale: Locale): Speaker[] {
  const result: Speaker[] = [];
  for (const person of people) {
    const name = displayName(person, locale);
    const seconds = merged.speakers.find((s) => s.speaker === person.speaker)?.seconds ?? 0;
    const existing = result.find((s) => s.name === name);
    if (existing) {
      existing.talkSeconds += seconds;
      existing.role ??= person.role;
      existing.language ??= person.language ?? null;
    } else {
      result.push({ name, role: person.role, language: person.language ?? null, talkSeconds: seconds, talkShare: 0 });
    }
  }
  for (const s of result) s.talkShare = durationSeconds > 0 ? s.talkSeconds / durationSeconds : 0;
  return result;
}
