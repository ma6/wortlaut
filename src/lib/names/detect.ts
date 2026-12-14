// Names from the interview itself (#34, pure, unit-tested, no model):
// people introduce themselves ("Ich heiße Søren", "my name is Łucja") or
// are addressed by others ("Danke, Łucja"). Only clear cases become a
// suggestion; nothing is filled in without a click.

export interface TurnText {
  /** 0-based speaker number, as in the transcript. */
  speaker: number;
  text: string;
  /** Start in seconds, if known. */
  start?: number;
}

export interface NameSuggestion {
  speaker: number;
  name: string;
  /** The sentence the name was found in, shortened. */
  quote: string;
}

export interface Hint {
  speaker: number;
  name: string;
  weight: number;
  quote: string;
}

/** Strong introductions count 2, weak ones and being addressed 1. */
export const SUGGEST_FROM = 2;
/** Introductions are only looked for in a person's first turns. */
const FIRST_TURNS = 3;
/** Being addressed counts in the first five minutes (or first 10 turns). */
const ADDRESS_SECONDS = 300;
const ADDRESS_TURNS = 10;

const WORD = String.raw`\p{Lu}[\p{Ll}\p{Lu}'’-]*`;
const NAME = String.raw`(?:(?:Frau|Herr|Mr\.?|Mrs\.?|Ms\.?|Dr\.?)\s+)?(${WORD}(?:\s+${WORD})?)`;
/** A name ends the clause: punctuation, "und"/"and" or the end of the text. */
const END = String.raw`(?=\s*(?:[.,!?;:…]|$|\s+(?:und|and|from|aus|von)\b))`;

/**
 * Trigger words in any case. The "i" flag cannot be used: it would let
 * \p{Lu} match lower-case letters, and names must start with a capital.
 */
function anyCase(source: string): string {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      out += c + source[++i];
    } else if (/[a-zäöü]/.test(c)) {
      out += `[${c}${c.toUpperCase()}]`;
    } else {
      out += c;
    }
  }
  return out;
}

function patterns(sources: string[]): RegExp[] {
  return sources.map((s) => new RegExp(String.raw`(?:^|[^\p{L}])(?:${anyCase(s)})\s+${NAME}${END}`, "gu"));
}

const STRONG: Record<string, RegExp[]> = {
  de: patterns([String.raw`mein\s+Name\s+ist`, String.raw`ich\s+hei(?:ß|ss)e`]),
  en: patterns([String.raw`my\s+name\s+is`, String.raw`my\s+name['’]s`, String.raw`call\s+me`]),
};

const WEAK: Record<string, RegExp[]> = {
  de: patterns([String.raw`ich\s+bin(?:\s+(?:der|die))?`, String.raw`hier\s+ist(?:\s+(?:der|die))?`]),
  en: patterns([String.raw`I['’]m`, String.raw`I\s+am`, String.raw`this\s+is`]),
};

const ADDRESS: Record<string, RegExp[]> = {
  de: patterns([String.raw`danke(?:\s+schön)?,?`, String.raw`hallo,?`, String.raw`hi,?`, String.raw`hey,?`, String.raw`servus,?`, String.raw`moin,?`]),
  en: patterns([String.raw`thanks,?`, String.raw`thank\s+you,?`, String.raw`hello,?`, String.raw`hi,?`, String.raw`hey,?`]),
};

/** Capitalised words that are no names: roles, jobs, languages, time … */
const NOT_NAMES = new Set(
  [
    // German
    "Alle", "Alles", "Allerseits", "Danke", "Deutsch", "Deutsche", "Deutscher", "Englisch", "Frau", "Gut",
    "Genau", "Herr", "Ihnen", "Ja", "Kunde", "Kundin", "Leute", "Moderation", "Moderator", "Mutter", "Nein",
    "Okay", "Ok", "Product", "Owner", "Manager", "Managerin", "Designer", "Entwickler", "Student", "Lehrer",
    "Rentner", "Berater", "Ingenieur", "Teil", "Team", "Teamleiter", "Vater", "Zusammen", "Super", "Prima",
    "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag",
    "Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober",
    "November", "Dezember",
    // English
    "All", "Everyone", "Everybody", "English", "German", "American", "British", "French", "Fine", "Good",
    "Great", "Glad", "Happy", "Here", "Back", "Ready", "Sorry", "Sure", "Just", "Not", "Really", "So",
    "Thanks", "Yes", "No", "Well", "Guys", "Folks", "There", "Team", "Monday", "Tuesday", "Wednesday",
    "Thursday", "Friday", "Saturday", "Sunday", "January", "March", "June", "July", "October", "December",
    "I", "I'm", "I’m", "It", "That", "This", "The", "A", "An", "We", "You",
  ].map((w) => w.toLowerCase()),
);

/** German job and nationality forms: Designerin, Polizistin, Studentin, Pastorin. */
const ROLE_SUFFIX = /(?:erin|istin|entin|orin|eurin|ierin|ent|ist)$/u;

function plausible(name: string, language: string): boolean {
  const words = name.split(/\s+/);
  if (words.some((w) => NOT_NAMES.has(w.toLowerCase()))) return false;
  if (language === "de" && words.some((w) => w.length > 5 && ROLE_SUFFIX.test(w))) return false;
  return words.every((w) => w.length >= 2 || /^\p{Lu}\.?$/u.test(w));
}

function languagesFor(language: string | null): string[] {
  if (language === "de" || language === "en") return [language];
  return ["de", "en"];
}

/** The sentence around a position, at most about 100 characters. */
export function quoteAround(text: string, at: number): string {
  const before = text.slice(0, at);
  const start = Math.max(before.search(/[^.!?…]*$/u), 0);
  const rest = text.slice(at);
  const endMatch = /[.!?…]/u.exec(rest);
  const end = endMatch ? at + endMatch.index + 1 : text.length;
  let quote = text.slice(start, end).trim();
  if (quote.length > 100) quote = `${quote.slice(0, 99).trimEnd()}…`;
  return quote;
}

function* matches(text: string, list: RegExp[]): Generator<{ name: string; at: number }> {
  for (const re of list) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      yield { name: m[1].replace(/\s+/g, " "), at: m.index ?? 0 };
    }
  }
}

/** All hints, for tests and for #12 (names to look for in the text). */
export function findHints(turns: readonly TurnText[], language: string | null): Hint[] {
  const hints: Hint[] = [];
  const langs = languagesFor(language);
  const seen = new Map<number, number>();
  const speakers = [...new Set(turns.map((t) => t.speaker))];

  turns.forEach((turn, i) => {
    const count = (seen.get(turn.speaker) ?? 0) + 1;
    seen.set(turn.speaker, count);
    for (const lang of langs) {
      if (count <= FIRST_TURNS) {
        for (const [list, weight] of [
          [STRONG[lang], 2],
          [WEAK[lang], 1],
        ] as const) {
          for (const m of matches(turn.text, list)) {
            if (plausible(m.name, lang)) {
              hints.push({ speaker: turn.speaker, name: m.name, weight, quote: quoteAround(turn.text, m.at) });
            }
          }
        }
      }
      const early = turn.start !== undefined ? turn.start < ADDRESS_SECONDS : i < ADDRESS_TURNS;
      if (!early) continue;
      const next = turns.slice(i + 1).find((t) => t.speaker !== turn.speaker)?.speaker;
      const other = speakers.length === 2 ? speakers.find((s) => s !== turn.speaker) : undefined;
      const addressed = next ?? other;
      if (addressed === undefined) continue;
      for (const m of matches(turn.text, ADDRESS[lang])) {
        if (plausible(m.name, lang)) {
          hints.push({ speaker: addressed, name: m.name, weight: 1, quote: quoteAround(turn.text, m.at) });
        }
      }
    }
  });
  return hints;
}

/** "Søren" and "Søren Kühn" are the same person; the longer form wins. */
function sameName(a: string, b: string): boolean {
  const x = a.toLocaleLowerCase();
  const y = b.toLocaleLowerCase();
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

/**
 * One suggestion per speaker whose hints add up to at least SUGGEST_FROM,
 * point to one name only, and do not point to the same name as for someone
 * else.
 */
export function suggestNames(turns: readonly TurnText[], language: string | null): Map<number, NameSuggestion> {
  const hints = findHints(turns, language);
  const best = new Map<number, NameSuggestion & { score: number }>();
  for (const speaker of new Set(hints.map((h) => h.speaker))) {
    const groups: { name: string; score: number; quote: string; weight: number }[] = [];
    for (const h of hints.filter((x) => x.speaker === speaker)) {
      const group = groups.find((g) => sameName(g.name, h.name));
      if (!group) {
        groups.push({ name: h.name, score: h.weight, quote: h.quote, weight: h.weight });
        continue;
      }
      group.score += h.weight;
      if (h.name.length > group.name.length) group.name = h.name;
      if (h.weight > group.weight) {
        group.quote = h.quote;
        group.weight = h.weight;
      }
    }
    if (groups.length !== 1) continue;
    const [g] = groups;
    if (g.score >= SUGGEST_FROM) best.set(speaker, { speaker, name: g.name, quote: g.quote, score: g.score });
  }
  const result = new Map<number, NameSuggestion>();
  for (const [speaker, s] of best) {
    const clash = [...best.values()].some((o) => o.speaker !== speaker && sameName(o.name, s.name));
    if (!clash) result.set(speaker, { speaker, name: s.name, quote: s.quote });
  }
  return result;
}
