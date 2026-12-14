// Turns transcription data into sentences for the UI (pure, unit-tested).

import { t, type Locale } from "../i18n/index.svelte";
import { entryName } from "../models/models";
import type { Detection, TranscribeError, TranscribeErrorCode } from "./types";

const KNOWN_CODES: readonly TranscribeErrorCode[] = [
  "modelMissing",
  "unreadableAudio",
  "alreadyRunning",
  "cancelled",
  "failed",
];

/** Normalises whatever `invoke` rejected with into a TranscribeError. */
export function toTranscribeError(error: unknown): TranscribeError {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (KNOWN_CODES.includes(code as TranscribeErrorCode)) return error as TranscribeError;
  }
  return { code: "failed", detail: String(error) };
}

export function transcribeErrorMessage(error: TranscribeError, model: string, locale: Locale): string {
  return t(`transcribe.error.${error.code}`, { name: entryName(model, locale) }, locale);
}

/** Above this, a language outside the input languages is worth suggesting. */
export const SUGGEST_THRESHOLD = 0.5;

/** A language the recording clearly sounds like but that is not an input language. */
export function suggestedLanguage(detection: Detection, inputLanguages: readonly string[]): string | null {
  const top = detection.topOverall;
  if (!top || inputLanguages.includes(top.code) || top.probability <= SUGGEST_THRESHOLD) return null;
  return top.code;
}
