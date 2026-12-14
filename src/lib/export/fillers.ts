// Smoothed mode (#10): filler words leave the export, the punctuation
// around them is tidied up (pure, unit-tested). Only hesitation sounds are
// removed; words with meaning ("like", "also") and agreement ("mhm") stay.

const LISTS: Record<string, readonly string[]> = {
  de: ["äh", "ähm", "äm", "öh", "öhm", "hm", "hmm", "ehm"],
  en: ["uh", "um", "uhm", "er", "erm", "hmm", "mm"],
};

/** Without a known language: both lists, minus words that mean something elsewhere ("er"). */
const ANY = [...new Set([...LISTS.de, ...LISTS.en])].filter((w) => w !== "er");

export function fillerList(language: string | null): readonly string[] {
  if (language === null) return ANY;
  return LISTS[language] ?? [];
}

/** A word of the transcript; timing and probability ride along unchanged. */
export interface Token {
  text: string;
  start?: number;
  end?: number;
  probability?: number;
}

const LEADING = /^[\p{P}\p{S}]*/u;
const TRAILING = /[\p{P}\p{S}]*$/u;
const SENTENCE_END = /[.!?…]+$/u;

function core(text: string): string {
  return text.replace(LEADING, "").replace(TRAILING, "").toLowerCase();
}

function trailing(text: string): string {
  return TRAILING.exec(text)?.[0] ?? "";
}

function withoutTrailing(text: string): string {
  return text.replace(TRAILING, "");
}

function capitalise(text: string): string {
  const at = text.search(/\p{L}/u);
  return at === -1 ? text : text.slice(0, at) + text[at].toLocaleUpperCase() + text.slice(at + 1);
}

/**
 * Removes filler words. A filler between commas takes the comma before it
 * along ("hab, äh, keine" → "hab keine"); a filler that ends a sentence
 * hands its full stop to the word before; a sentence that started with a
 * filler starts with a capital again.
 */
export function removeFillers<T extends Token>(tokens: readonly T[], language: string | null): T[] {
  const list = new Set(fillerList(language));
  if (list.size === 0) return [...tokens];
  const out: T[] = [];
  let capitaliseNext = false;
  for (const token of tokens) {
    if (list.has(core(token.text))) {
      const punct = trailing(token.text);
      const prev = out.at(-1);
      const atSentenceStart = !prev || SENTENCE_END.test(prev.text);
      if (atSentenceStart) {
        capitaliseNext = true;
      } else if (prev && SENTENCE_END.test(punct)) {
        out[out.length - 1] = { ...prev, text: withoutTrailing(prev.text) + punct.replace(/,+/g, "") };
        capitaliseNext = true;
      } else if (prev && punct.includes(",") && prev.text.endsWith(",")) {
        out[out.length - 1] = { ...prev, text: prev.text.slice(0, -1) };
      }
      continue;
    }
    out.push(capitaliseNext ? { ...token, text: capitalise(token.text) } : token);
    capitaliseNext = false;
  }
  return out;
}
