// First-launch setup (#33): when it is shown and how it pre-fills (pure, unit-tested).

import { isWhisperEntry, type ModelEntry } from "./models/models";

/**
 * null while the model list is unknown. The setup is needed until it was
 * finished, and only while a speech recognition model or the speaker
 * separation is missing.
 */
export function setupNeeded(setupDone: boolean, entries: readonly ModelEntry[]): boolean | null {
  if (setupDone) return false;
  if (entries.length === 0) return null;
  const whisperReady = entries.some((e) => isWhisperEntry(e) && e.status.state === "installed");
  const speakersReady = entries.some((e) => e.key === "diarization" && e.status.state === "installed");
  return !(whisperReady && speakersReady);
}

/** System tags whose language whisper knows under another code. */
const ALIASES: Record<string, string> = { nb: "no", nn: "no", iw: "he", fil: "tl" };

/** The system language plus English, as far as whisper knows them. */
export function initialInputLanguages(systemTag: string | null, whisperLanguages: readonly string[]): string[] {
  const primary = systemTag?.split(/[-_]/)[0]?.toLowerCase() ?? "";
  const code = ALIASES[primary] ?? primary;
  const result: string[] = [];
  if (code && whisperLanguages.includes(code)) result.push(code);
  if (!result.includes("en")) result.push("en");
  return result;
}
