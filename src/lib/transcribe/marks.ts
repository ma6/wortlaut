// Transcription marks (#71): what was said and how, never what it means.
// A fixed list, written in the language of the interface ([lacht],
// [laughs]); both languages are recognised when reading, and a mark is
// never translated afterwards.

import { t, type Locale, LOCALES } from "../i18n/index.svelte";

export const MARKS = ["laugh", "sigh", "cough", "noise", "inaudible", "crosstalk", "redacted"] as const;
export type Mark = (typeof MARKS)[number];

/** The text of a mark without brackets, e.g. "lacht". */
export function markLabel(mark: Mark, locale: Locale): string {
  return t(`marks.${mark}`, undefined, locale);
}

/** `[lacht]` */
export function markText(mark: Mark, locale: Locale): string {
  return `[${markLabel(mark, locale)}]`;
}

const known = new Map<string, Mark>(
  MARKS.flatMap((mark) => LOCALES.map((locale) => [markLabel(mark, locale).toLocaleLowerCase(), mark] as const)),
);

/** The mark a bracket text stands for, in either language; null for other notes like [Firma]. */
export function markOf(value: string): Mark | null {
  return known.get(value.trim().toLocaleLowerCase()) ?? null;
}

/**
 * What whisper writes for sounds, learnt from subtitles: "(lacht)",
 * "[LAUGHTER]", "*seufzt*" and so on, in German and English.
 */
const SPOKEN: Record<Exclude<Mark, "redacted" | "crosstalk">, RegExp> = {
  laugh: /^(lacht|lachen|lachend|gelächter|lacht leise|lacht kurz|laughs|laugh|laughing|laughter|chuckles)$/,
  sigh: /^(seufzt|seufzen|sighs|sigh|sighing)$/,
  cough: /^(hustet|husten|räuspert sich|räuspern|coughs|cough|coughing|clears throat)$/,
  noise: /^(geräusch|geräusche|hintergrundgeräusche|musik|applaus|klatschen|noise|background noise|music|applause)$/,
  inaudible: /^(unverständlich|unverstaendlich|inaudible|unintelligible|unclear)$/,
};
const CROSSTALK = /^(überlappend|durcheinander|crosstalk|overlapping|overlapping speech)$/;

/** The mark for what whisper wrote inside brackets, or null. */
export function spokenMark(inner: string): Mark | null {
  const text = inner.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  if (CROSSTALK.test(text)) return "crosstalk";
  for (const [mark, pattern] of Object.entries(SPOKEN) as [Mark, RegExp][]) {
    if (pattern.test(text)) return mark;
  }
  return null;
}
