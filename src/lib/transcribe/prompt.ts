// The prompt whisper gets before the recording (#10, pure, unit-tested).
// Whisper takes it as what was said before and continues in its style.

import type { Mode } from "../options";

/**
 * Text full of filler words: whisper drops them unless it has seen them
 * before. Only for languages with a filler list.
 */
const VERBATIM: Record<string, string> = {
  de: "Ähm, also, äh, ich mein, hm, ja.",
  en: "Um, so, uh, I mean, hmm, yeah.",
};

/** Whisper reads at most 224 tokens of prompt; stay well below. */
export const MAX_PROMPT_CHARS = 600;

export function buildPrompt(mode: Mode, glossary: readonly string[], language: string | null): string | null {
  const parts: string[] = [];
  if (mode === "verbatim" && language && VERBATIM[language]) parts.push(VERBATIM[language]);
  let terms = "";
  for (const term of glossary) {
    const next = terms ? `${terms}, ${term}` : term;
    if (parts.join(" ").length + next.length + 2 > MAX_PROMPT_CHARS) break;
    terms = next;
  }
  if (terms) parts.push(`${terms}.`);
  return parts.length > 0 ? parts.join(" ") : null;
}
