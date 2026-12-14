// Options for one transcription. Tickets #10 to #12 add their fields here;
// profiles (#13) store exactly this structure.

/** Verbatim keeps filler words, smoothed leaves them out of the export (#10). */
export type Mode = "verbatim" | "smoothed";
export const MODES: readonly Mode[] = ["verbatim", "smoothed"];

export interface TranscriptionOptions {
  mode: Mode;
  /** Terms and product names whisper should spell right, one per entry. */
  glossary: string[];
}

export const DEFAULT_OPTIONS: TranscriptionOptions = {
  mode: "verbatim",
  glossary: [],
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
