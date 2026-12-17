// Transcription and speaker separation of one prepared recording, shared by
// the single import and the batch (#16). Speaker separation runs at the same
// time on the CPU; cancelling either drops the result.
//
// With mixed languages (#27) the speakers come first: each person's language
// is detected, then each stretch of speech on its own (#60), and the regions
// are transcribed in their language.

import { invoke } from "@tauri-apps/api/core";
import type { Detection, Diarization, Merged, Options, Transcript } from "./types";
import { toTranscribeError } from "./text";
import type { Replacement } from "./replace";
import { cleanTranscript } from "./clean";
import { i18n } from "../i18n/index.svelte";
import {
  blocksFor,
  chunkDetections,
  chunksFor,
  mainLanguage,
  regionsOverTime,
  speakerRanges,
  unsureChunks,
  type Chunk,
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
  /** The stretches are detected (#60); transcription comes next. */
  onLanguagesDone?: () => void;
}

/** What a transcript with one language per person needs to be changed later. */
export interface MixedResult {
  diarization: Diarization;
  regions: Region[];
  /** Language per speaker number. */
  speakerLanguages: Record<number, string>;
  /** Stretches detected on their own and what was found (#60); kept when a person's language changes. */
  chunks?: Chunk[];
  detections?: (Detection | null)[];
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
    const transcript = cleanTranscript(await invoke<Transcript>("transcribe", { wavPath: request.wavPath, options }), {
      replacements: request.replacements ?? [],
      locale: i18n.locale,
    });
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

  // Every stretch on its own: the interview may switch language, or a
  // passage may be in another one (#60). Without a result, per person.
  if (mixed.cancelled()) throw CANCELLED;
  const chunks = chunksFor(diarization.segments);
  const detectMany = (stretches: [number, number][][], progress: [number, number]) =>
    invoke<Detection[]>("detect_languages_in", {
      wavPath: request.wavPath,
      stretches,
      model: options.model,
      allowed: mixed.allowed,
      progress,
    }).catch((error: unknown): Detection[] => {
      if (toTranscribeError(error).code === "cancelled") throw CANCELLED;
      return [];
    });
  // Blocks first; only the stretches of unsure blocks one by one.
  const blocks = blocksFor(chunks);
  const range = (i: number): [number, number] => [chunks[i].start, chunks[i].end];
  const blockDetections = blocks.length > 0 ? await detectMany(blocks.map((b) => b.map(range)), [0, 0.6]) : [];
  if (mixed.cancelled()) throw CANCELLED;
  const unsure = unsureChunks(blocks, blockDetections);
  const own = new Map<number, Detection | null>();
  if (unsure.length > 0) {
    const found = await detectMany(
      unsure.map((i) => [range(i)]),
      [0.6, 1],
    );
    unsure.forEach((i, k) => own.set(i, found[k] ?? null));
  }
  const detections = chunkDetections(chunks.length, blocks, blockDetections, own);
  mixed.onLanguagesDone?.();
  if (mixed.cancelled()) throw CANCELLED;
  const languageOf = new Map(numbered(speakerLanguages));
  const regions = regionsOverTime(diarization.segments, languageOf, chunks, detections, duration, fallback, mixed.allowed);

  const transcript = cleanTranscript(await transcribeRegions(request.wavPath, regions, options.model, mixed.prompt), {
    replacements: request.replacements ?? [],
    locale: i18n.locale,
  });
  request.onTranscribed?.();
  const merged = await invoke<Merged>("merge_transcript", { transcript, diarization });
  return {
    transcript,
    merged,
    speakersFailed: false,
    mixed: { diarization, regions, speakerLanguages, chunks, detections },
  };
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
