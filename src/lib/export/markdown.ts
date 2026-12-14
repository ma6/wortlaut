// The transcript as Markdown with YAML front matter (pure, snapshot-tested).
// Format: docs/plaene/v1-transkription.md, section "Markdown-Format".

import { stringify } from "yaml";
import { formatTimestamp } from "../format";
import type { Locale } from "../i18n/index.svelte";
import type { Merged, Transcript, Turn } from "../transcribe/types";
import type { TranscriptionOptions } from "../options";
import { removeFillers, type Token } from "./fillers";
import type { Interview } from "./interview";
import { displayName, speakers, type Person } from "./people";

export interface ExportInput {
  transcript: Transcript;
  merged: Merged;
  people: readonly Person[];
  /** Study, participant ID, moderator and recording date (#9). */
  interview: Interview;
  /** What was chosen before transcribing: mode, glossary … */
  options: TranscriptionOptions;
  /** Path of the recording; only its file name is written. */
  sourcePath: string;
  appVersion: string;
  /** ISO 8601 with offset, e.g. "2026-12-14T17:30:00+01:00". */
  created: string;
  locale: Locale;
}

export const DIARIZATION = "sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)";

export function fileStem(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** A name inside **…**: one line, and asterisks must not end the bold text. */
function boldSafe(name: string): string {
  return name.replace(/\s+/g, " ").replace(/\*/g, "\\*");
}

export function renderMarkdown(input: ExportInput): string {
  const { transcript, merged, people, locale } = input;
  const withSpeakers = merged.speakers.length > 0;
  const sourceName = input.sourcePath.split(/[\\/]/).pop() ?? input.sourcePath;

  const front: Record<string, unknown> = {
    title: fileStem(input.sourcePath),
  };
  for (const key of ["study", "participant", "moderator", "recorded"] as const) {
    const value = input.interview[key].trim();
    if (value) front[key] = value;
  }
  Object.assign(front, {
    source: sourceName,
    duration: formatTimestamp(transcript.durationSeconds),
  });
  if (transcript.language) front.language = transcript.language;
  if (withSpeakers) {
    front.speakers = speakers(people, merged, transcript.durationSeconds, locale).map((s) => ({
      name: s.name,
      ...(s.role ? { role: s.role } : {}),
      talk_time: formatTimestamp(s.talkSeconds),
      talk_share: Math.round(s.talkShare * 100) / 100,
    }));
  }
  const { mode, glossary } = input.options;
  front.transcription = {
    model: transcript.model,
    mode,
    ...(glossary.length > 0 ? { glossary: [...glossary] } : {}),
    ...(withSpeakers ? { diarization: DIARIZATION } : {}),
    app: `Wortlaut ${input.appVersion}`,
    created: input.created,
  };

  // YAML 1.1 rules for quoting, so that "00:14:05", "no" or dates stay
  // strings in older parsers too.
  const yaml = stringify(front, { version: "1.1", lineWidth: 0 });

  const names = new Map(people.map((p) => [p.speaker, boldSafe(displayName(p, locale))]));
  const body = merged.turns
    .map((turn) => {
      const stamp = `[${formatTimestamp(turn.start)}]`;
      const head =
        turn.speaker === null ? stamp : `**${names.get(turn.speaker) ?? `Person ${turn.speaker + 1}`}** ${stamp}`;
      return `${head}\n${turnText(turn, input.options, transcript.language)}`;
    })
    .join("\n\n");

  return `---\n${yaml}---\n\n${body}\n`;
}

/** The words of a turn as text, without fillers in smoothed mode. */
function turnText(turn: Turn, options: TranscriptionOptions, language: string | null): string {
  let tokens: Token[] = turn.words.length > 0 ? turn.words : turn.text.trim().split(/\s+/).map((text) => ({ text }));
  if (options.mode === "smoothed") tokens = removeFillers(tokens, language);
  return tokens
    .map((t) => t.text)
    .join(" ")
    .trim();
}
