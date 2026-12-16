// Option profiles (#13): a named set of everything chosen before a
// transcription. Pure and unit-tested; the store reads and writes the files.

import { DEFAULT_OPTIONS, MODES, type TranscriptionOptions } from "../options";
import { EXPORT_FORMATS } from "../export/subtitles";
import { ROLES, type Role } from "../export/people";
import { validReplacements } from "../transcribe/replace";
import type { WhisperModel } from "../settings.svelte";

/** The profile created on first start; it can be changed, not deleted. */
export const STANDARD_ID = "standard";
/** "auto" uses the detected language (same as importer's AUTO). */
export const AUTO_LANGUAGE = "auto";
export const WHISPER_MODELS: readonly WhisperModel[] = ["large-v3-turbo", "small"];
/** Choices for the number of people; null means unknown. */
export const SPEAKER_COUNTS = [2, 3, 4, 5, 6] as const;

export interface ProfileOptions extends TranscriptionOptions {
  /** A whisper code or AUTO_LANGUAGE. */
  language: string;
  model: WhisperModel;
  /** Number of people for speaker separation; null means unknown. */
  speakers: number | null;
  /** Role per person in order of first speech, e.g. moderator first. */
  roles: (Role | null)[];
  /** Prefill for the interview details (#9). */
  study: string;
  moderator: string;
}

export interface Profile {
  id: string;
  name: string;
  options: ProfileOptions;
}

export function defaultProfileOptions(model: WhisperModel): ProfileOptions {
  return {
    ...structuredClone(DEFAULT_OPTIONS),
    language: AUTO_LANGUAGE,
    model,
    speakers: 2,
    roles: ["moderator", "participant"],
    study: "",
    moderator: "",
  };
}

export function standardProfile(model: WhisperModel, name: string): Profile {
  return { id: STANDARD_ID, name, options: defaultProfileOptions(model) };
}

export const isProfileId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{1,64}$/.test(id);

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/**
 * A profile from a file, or null if it has no id or name. Fields that are
 * missing or broken fall back to the defaults, so an older or hand-edited
 * file still opens.
 */
export function validateProfile(raw: unknown, fallbackModel: WhisperModel): Profile | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!isProfileId(r.id)) return null;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
  if (!name) return null;
  const o = (typeof r.options === "object" && r.options !== null ? r.options : {}) as Record<string, unknown>;
  const d = defaultProfileOptions(fallbackModel);
  const options: ProfileOptions = {
    mode: MODES.includes(o.mode as never) ? (o.mode as ProfileOptions["mode"]) : d.mode,
    glossary: Array.isArray(o.glossary)
      ? o.glossary.filter((g): g is string => isText(g, 200) && g.trim() !== "").slice(0, 500)
      : d.glossary,
    replacements: validReplacements(o.replacements) ?? d.replacements,
    uncertainBelow:
      o.uncertainBelow === null ? null : inRange(o.uncertainBelow, 0.05, 0.95) ? o.uncertainBelow : d.uncertainBelow,
    pausesFrom: o.pausesFrom === null ? null : inRange(o.pausesFrom, 1, 60) ? Math.round(o.pausesFrom) : d.pausesFrom,
    pseudonymize: typeof o.pseudonymize === "boolean" ? o.pseudonymize : d.pseudonymize,
    extraFormats: Array.isArray(o.extraFormats)
      ? EXPORT_FORMATS.filter((f) => (o.extraFormats as unknown[]).includes(f))
      : d.extraFormats,
    mixedLanguages: typeof o.mixedLanguages === "boolean" ? o.mixedLanguages : d.mixedLanguages,
    language:
      o.language === AUTO_LANGUAGE || (typeof o.language === "string" && /^[a-z]{2,3}$/.test(o.language))
        ? o.language
        : d.language,
    model: WHISPER_MODELS.includes(o.model as never) ? (o.model as WhisperModel) : d.model,
    speakers:
      o.speakers === null ? null : SPEAKER_COUNTS.includes(o.speakers as never) ? (o.speakers as number) : d.speakers,
    roles: Array.isArray(o.roles)
      ? o.roles.slice(0, 6).map((role) => (ROLES.includes(role as never) ? (role as Role) : null))
      : d.roles,
    study: isText(o.study, 200) ? o.study : d.study,
    moderator: isText(o.moderator, 200) ? o.moderator : d.moderator,
  };
  return { id: r.id, name, options };
}

/**
 * The profile a transcript was made with (#64): by id, else by name for
 * older files. Null when it is gone (renamed before ids, or deleted), so a
 * correction never lands in another profile unnoticed. Without any profile
 * in the transcript, the preselected one.
 */
export function profileOf(
  meta: { profile: string | null; profileId: string | null },
  list: readonly Profile[],
  preferred: Profile,
): Profile | null {
  if (meta.profileId) return list.find((p) => p.id === meta.profileId) ?? null;
  if (meta.profile) return list.find((p) => p.name === meta.profile) ?? null;
  return preferred;
}

/**
 * Where "remember" writes a correction (#67): "Standard" is fixed, so a
 * transcript made with it uses the preselected profile instead, or "new"
 * when that is "Standard" too (a copy is made on first use).
 */
export function rememberTarget(
  meta: { profile: string | null; profileId: string | null },
  list: readonly Profile[],
  preferred: Profile,
): Profile | "new" | null {
  const profile = profileOf(meta, list, preferred);
  if (profile?.id !== STANDARD_ID) return profile;
  return preferred.id !== STANDARD_ID ? preferred : "new";
}

/**
 * The options of an older, stored "Standard" worth keeping as a copy (#67):
 * null if the file is broken or holds just the defaults.
 */
export function standardToKeep(raw: unknown, model: WhisperModel): ProfileOptions | null {
  const profile = validateProfile(raw, model);
  if (!profile) return null;
  return changedFields(defaultProfileOptions(model), profile.options).size > 0 ? profile.options : null;
}

/** The transcription part of the profile options. */
export function transcriptionOptions(o: ProfileOptions): TranscriptionOptions {
  return {
    mode: o.mode,
    glossary: [...o.glossary],
    replacements: o.replacements.map((r) => ({ ...r })),
    uncertainBelow: o.uncertainBelow,
    pausesFrom: o.pausesFrom,
    pseudonymize: o.pseudonymize,
    extraFormats: [...o.extraFormats],
    mixedLanguages: o.mixedLanguages,
  };
}

/** Option fields that differ between two sets; used for the "changed" marks. */
export function changedFields<T extends object>(a: T, b: T): Set<keyof T> {
  const changed = new Set<keyof T>();
  for (const key of Object.keys(a) as (keyof T)[]) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) changed.add(key);
  }
  return changed;
}

/** "Interviews (Kopie)", "Interviews (Kopie 2)" … not yet taken. */
export function copyName(name: string, taken: readonly string[], copy: string): string {
  const base = name.replace(new RegExp(`\\s*\\(${copy}(?: \\d+)?\\)$`), "");
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${base} (${copy})` : `${base} (${copy} ${n})`;
    if (!taken.includes(candidate)) return candidate;
  }
}

