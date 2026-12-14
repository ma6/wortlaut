// Turns transcription data into sentences for the UI (pure, unit-tested).

import { t, type Locale } from "../i18n/index.svelte";
import { entryName } from "../models/models";
import type { TranscribeError, TranscribeErrorCode } from "./types";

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
