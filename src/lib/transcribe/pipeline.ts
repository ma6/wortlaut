// Transcription and speaker separation of one prepared recording, shared by
// the single import and the batch (#16). Speaker separation runs at the same
// time on the CPU; cancelling either drops the result.
//
// With mixed languages (#27) the speakers come first: each person's language
// is detected, and the regions are transcribed in their language.

import { invoke } from "@tauri-apps/api/core";
import type { Detection, Diarization, Merged, Options, Transcript } from "./types";
import { toTranscribeError } from "./text";
import { applyReplacements, type Replacement } from "./replace";
import {
  applyDetections,
  buildRegions,
  mainLanguage,
  regionsToRecheck,
  speakerRanges,
  type Region,
} from "./regions";

export interface PipelineRequest {
  wavPath: string;
  /** Resolved after speaker separation has started (e.g. after language detection). */
  options: () => Promise<Options>;
  /** Number of people; null means unknown. */
  speakers: number | null;
  separate: boolean;
  /** Wrong → right, applied to the words before merging (#59). */
  replacements?: readonly Replacement[];
  /** One language per person (#27); needs `separate`. */
  mixed?: MixedRequest | null;
  /** Speaker separation finished. */
  onSpeakersDone?: () => void;
  /** Whisper finished; speaker separation may still run. */
  onTranscribed?: () => void;
}

export interface MixedRequest {
  /** The input languages; only these are detected. */
  allowed: string[];
  /** Length of the recording, if known. */
  durationSeconds: number | null;
  /** Glossary and filler words for whisper in one language. */
  prompt: (language: string) => string | null;
  /** Cancelled by the user between two steps. */
  cancelled: () => boolean;
}

/** What a transcript with one language per person needs to be changed later. */
export interface MixedResult {
  diarization: Diarization;
  regions: Region[];
  /** Language per speaker number. */
  speakerLanguages: Record<number, string>;
}

export interface PipelineResult {
  transcript: Transcript;
  merged: Merged;
  /** Speaker separation was wanted but failed. */
  speakersFailed: boolean;
  /** Set when languages were detected per person. */
  mixed: MixedResult | null;
}

const CANCELLED = { code: "cancelled" };

/** Throws the transcribe error, `{ code: "cancelled" }` when cancelled. */
export async function transcribeAndSeparate(request: PipelineRequest): Promise<PipelineResult> {
  const diarizing: Promise<Diarization | "failed" | "cancelled" | null> = request.separate
    ? invoke<Diarization>("diarize", { wavPath: request.wavPath, speakers: request.speakers })
        .then((d) => {
          request.onSpeakersDone?.();
          return d;
        })
        .catch((error: unknown) =>
          toTranscribeError(error).code === "cancelled" ? ("cancelled" as const) : ("failed" as const),
        )
    : Promise.resolve(null);

  try {
    if (request.separate && request.mixed) {
      const diarization = await diarizing;
      if (diarization === "cancelled") throw CANCELLED;
      if (diarization !== "failed" && diarization !== null && diarization.segments.length > 0) {
        return await transcribeMixed(request, request.mixed, diarization);
      }
    }
    const options = await request.options();
    const transcript = applyReplacements(
      await invoke<Transcript>("transcribe", { wavPath: request.wavPath, options }),
      request.replacements ?? [],
    );
    request.onTranscribed?.();
    const diarization = await diarizing;
    // Cancelled while waiting for the speakers: the transcript is dropped too.
    if (diarization === "cancelled") throw CANCELLED;
    const merged = await invoke<Merged>("merge_transcript", {
      transcript,
      diarization: diarization === "failed" ? null : diarization,
    });
    return { transcript, merged, speakersFailed: diarization === "failed", mixed: null };
  } catch (error) {
    void invoke("cancel_diarization");
    throw error;
  }
}

async function transcribeMixed(
  request: PipelineRequest,
  mixed: MixedRequest,
  diarization: Diarization,
): Promise<PipelineResult> {
  const options = await request.options();
  if (mixed.cancelled()) throw CANCELLED;
  const fallback = options.language ?? mixed.allowed[0] ?? "en";
  const detect = (ranges: [number, number][]) =>
    invoke<Detection>("detect_language_in", {
      wavPath: request.wavPath,
      ranges,
      model: options.model,
      allowed: mixed.allowed,
    }).catch(() => null);

  const speakerLanguages: Record<number, string> = {};
  for (const [speaker, ranges] of speakerRanges(diarization.segments)) {
    if (mixed.cancelled()) throw CANCELLED;
    speakerLanguages[speaker] = (await detect(ranges))?.language ?? fallback;
  }
  const duration = mixed.durationSeconds ?? Math.max(...diarization.segments.map((s) => s.end));
  let regions = buildRegions(diarization.segments, new Map(numbered(speakerLanguages)), duration, fallback);

  // A person may switch language: long regions get a second look.
  if (new Set(Object.values(speakerLanguages)).size > 1) {
    const detections = new Map<number, Detection | null>();
    for (const i of regionsToRecheck(regions)) {
      if (mixed.cancelled()) throw CANCELLED;
      detections.set(i, await detect([[regions[i].start, regions[i].end]]));
    }
    regions = applyDetections(regions, detections, mixed.allowed);
  }
  if (mixed.cancelled()) throw CANCELLED;

  const transcript = applyReplacements(
    await transcribeRegions(request.wavPath, regions, options.model, mixed.prompt),
    request.replacements ?? [],
  );
  request.onTranscribed?.();
  const merged = await invoke<Merged>("merge_transcript", { transcript, diarization });
  return { transcript, merged, speakersFailed: false, mixed: { diarization, regions, speakerLanguages } };
}

/** Regions covering the whole recording. One language: the normal run; several: region by region. */
export async function transcribeRegions(
  wavPath: string,
  regions: Region[],
  model: string,
  prompt: (language: string) => string | null,
): Promise<Transcript> {
  const languages = new Set(regions.map((r) => r.language));
  if (languages.size === 1) {
    const [language] = languages;
    return invoke<Transcript>("transcribe", { wavPath, options: { model, language, prompt: prompt(language) } });
  }
  const withPrompts = regions.map((r) => ({ ...r, prompt: prompt(r.language) }));
  const transcript = await invoke<Transcript>("transcribe_regions", { wavPath, regions: withPrompts, model });
  return { ...transcript, language: mainLanguage(regions) };
}

/** Speaker numbers back from the keys of a record. */
export function numbered<T>(record: Record<number, T>): [number, T][] {
  return Object.entries(record).map(([key, value]) => [Number(key), value]);
}
