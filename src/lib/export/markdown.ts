// The transcript as Markdown with YAML front matter (pure, snapshot-tested).
// Format: docs/plaene/v1-transkription.md, section "Markdown-Format".

import { stringify } from "yaml";
import { formatTimestamp } from "../format";
import type { Locale } from "../i18n/index.svelte";
import type { Merged, Transcript, Turn } from "../transcribe/types";
import type { TranscriptionOptions } from "../options";
import { renderTurnText } from "./turntext";
import type { Interview } from "./interview";
import { displayName, speakers, type Person } from "./people";
import type { ImportFormat, Timing } from "../import/transcripts";

export interface ExportInput {
  transcript: Transcript;
  merged: Merged;
  people: readonly Person[];
  /** Study, participant ID, moderator and recording date (#9). */
  interview: Interview;
  /** What was chosen before transcribing: mode, glossary … */
  options: TranscriptionOptions;
  /** Name of the profile the options came from (#13). */
  profile?: string;
  /** Its id, which stays when the profile is renamed (#64). */
  profileId?: string;
  /** Path of the recording; only its file name is written. */
  sourcePath: string;
  /** A video from a link (#19): its address, title and channel. */
  link?: { url: string; title: string | null; channel: string | null } | null;
  /** A transcript made elsewhere (#18); `sourcePath` is then the imported file or empty when pasted. */
  imported?: { format: ImportFormat; timing: Timing; title: string | null } | null;
  appVersion: string;
  /** ISO 8601 with offset, e.g. "2026-12-14T17:30:00+01:00". */
  created: string;
  locale: Locale;
}

/** Version of the transcript format (docs/format.md, #82). Only additions within a version. */
export const FORMAT_VERSION = 1;

export const DIARIZATION = "sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)";

export function fileStem(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** A name inside **…**: one line, and asterisks must not end the bold text. */
export function boldSafe(name: string): string {
  return name.replace(/\s+/g, " ").replace(/\*/g, "\\*");
}

export function renderMarkdown(input: ExportInput): string {
  const { transcript, merged, people, locale } = input;
  const withSpeakers = merged.speakers.length > 0;
  const sourceName = input.sourcePath.split(/[\\/]/).pop() ?? input.sourcePath;

  const link = input.link ?? null;
  const imported = input.imported ?? null;
  const front: Record<string, unknown> = {
    title: link?.title?.trim() || imported?.title?.trim() || fileStem(input.sourcePath) || "Transcript",
  };
  for (const key of ["study", "participant", "moderator", "recorded"] as const) {
    const value = input.interview[key].trim();
    if (value) front[key] = value;
  }
  if (link || sourceName) front.source = link ? link.url : sourceName;
  if (link?.title) front.source_title = link.title;
  if (link?.channel) front.source_channel = link.channel;
  if (transcript.durationSeconds > 0) front.duration = formatTimestamp(transcript.durationSeconds);
  // Speaking time needs the exact times of every turn.
  const timed = !imported || imported.timing === "exact";
  if (transcript.language) front.language = transcript.language;
  const languages = spokenLanguages(transcript);
  if (languages.length > 1) front.languages = languages;
  if (withSpeakers) {
    front.speakers = speakers(people, merged, transcript.durationSeconds, locale).map((s) => ({
      name: s.name,
      ...(s.role ? { role: s.role } : {}),
      ...(languages.length > 1 && s.language ? { language: s.language } : {}),
      ...(timed
        ? { talk_time: formatTimestamp(s.talkSeconds), talk_share: Math.round(s.talkShare * 100) / 100 }
        : {}),
    }));
  }
  const { mode, glossary, uncertainBelow, pausesFrom } = input.options;
  const readingAids = {
    ...(uncertainBelow !== null ? { uncertain_below: uncertainBelow } : {}),
    ...(pausesFrom !== null ? { pauses_from: pausesFrom } : {}),
  };
  front.transcription = imported
    ? {
        format: FORMAT_VERSION,
        ...(input.profile ? { profile: input.profile } : {}),
        ...(input.profileId ? { profile_id: input.profileId } : {}),
        imported_from: imported.format,
        timing: imported.timing,
        mode,
        app: `Wortlaut ${input.appVersion}`,
        created: input.created,
      }
    : {
        format: FORMAT_VERSION,
        ...(input.profile ? { profile: input.profile } : {}),
        ...(input.profileId ? { profile_id: input.profileId } : {}),
        model: transcript.model,
        mode,
        ...(glossary.length > 0 ? { glossary: [...glossary] } : {}),
        ...(Object.keys(readingAids).length > 0 ? { reading_aids: readingAids } : {}),
        ...(withSpeakers ? { diarization: DIARIZATION } : {}),
        ...(input.options.mixedLanguages ? { mixed_languages: true } : {}),
        ...(transcript.removed ? { removed_phrases: transcript.removed } : {}),
        app: `Wortlaut ${input.appVersion}`,
        created: input.created,
      };

  // YAML 1.1 rules for quoting, so that "00:14:05", "no" or dates stay
  // strings in older parsers too.
  const yaml = stringify(front, { version: "1.1", lineWidth: 0 });

  const names = new Map(people.map((p) => [p.speaker, boldSafe(displayName(p, locale))]));
  const languageOf = new Map(people.map((p) => [p.speaker, p.language ?? transcript.language]));
  const body = merged.turns
    .map((turn, i) => {
      const stamp = `[${formatTimestamp(turn.start)}]`;
      const head =
        turn.speaker === null ? stamp : `**${names.get(turn.speaker) ?? `Person ${turn.speaker + 1}`}** ${stamp}`;
      const previousEnd = i > 0 ? merged.turns[i - 1].end : null;
      const language = turn.speaker === null ? transcript.language : (languageOf.get(turn.speaker) ?? transcript.language);
      return `${head}\n${turnText(turn, input.options, language, previousEnd)}`;
    })
    .join("\n\n");

  return `---\n${yaml}---\n\n${body}\n`;
}

/** Languages of a transcript made region by region (#27), longest first. */
export function spokenLanguages(transcript: Transcript): string[] {
  const time = new Map<string, number>();
  for (const s of transcript.segments) {
    if (s.language) time.set(s.language, (time.get(s.language) ?? 0) + (s.end - s.start));
  }
  return [...time.entries()].sort((a, b) => b[1] - a[1]).map(([language]) => language);
}

/** Words of the turn with timing; turns from tests may only have text. */
function turnText(turn: Turn, options: TranscriptionOptions, language: string | null, previousEnd: number | null) {
  const words = turn.words.length > 0 ? turn.words : turn.text.trim().split(/\s+/).map((text) => ({ text }));
  return renderTurnText(words, options, language, previousEnd);
}
