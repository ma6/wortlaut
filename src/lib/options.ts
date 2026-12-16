// Options for one transcription. Tickets #10 to #12 add their fields here;
// profiles (#13) store exactly this structure.

import type { ExportFormat } from "./export/subtitles";
import type { Replacement } from "./transcribe/replace";

/** Verbatim keeps filler words, smoothed leaves them out of the export (#10). */
export type Mode = "verbatim" | "smoothed";
export const MODES: readonly Mode[] = ["verbatim", "smoothed"];

export interface TranscriptionOptions {
  mode: Mode;
  /** Terms and product names whisper should spell right, one per entry. */
  glossary: string[];
  /** Wrong → right, applied after every transcription (#59). */
  replacements: Replacement[];
  /** Words below this probability are marked ==like this== (#11); null: off. */
  uncertainBelow: number | null;
  /** Gaps from this many seconds on become [Pause 6 s] (#11); null: off. */
  pausesFrom: number | null;
  /** Offer a pseudonymised copy right after the first save (#12). */
  pseudonymize: boolean;
  /** Also written next to the .md when saving (#15). */
  extraFormats: ExportFormat[];
  /** One language per person, from the input languages (#27). */
  mixedLanguages: boolean;
}

export const DEFAULT_OPTIONS: TranscriptionOptions = {
  mode: "verbatim",
  glossary: [],
  replacements: [],
  uncertainBelow: 0.5,
  pausesFrom: 3,
  pseudonymize: false,
  extraFormats: [],
  mixedLanguages: false,
};

/** Glossary entries from text with one term per line (or comma). */
export function parseGlossary(text: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of text.split(/[\n,;]/)) {
    const term = raw.replace(/\s+/g, " ").trim();
    if (term && !seen.has(term.toLowerCase())) {
      seen.add(term.toLowerCase());
      terms.push(term);
    }
  }
  return terms;
}
