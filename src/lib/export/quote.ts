// A selected passage as a quote with its source (#99, pure, unit-tested):
// what was said, who said it, when, and in which study. Work notes and the
// marks of uncertain words stay out; transcription marks and pauses stay,
// they belong to what was said. Pseudonymised, people get the pseudonyms of
// the pseudonymised version and names in the text are replaced.

import { formatTimestamp } from "../format";
import { withoutNotes } from "../document/annotate";
import type { OwnTerm } from "../document/frontmatter";
import { turnSpans, turnsBetween } from "../document/retranscribe";
import type { Locale } from "../i18n/index.svelte";
import type { NameSuggestion } from "../names/detect";
import { buildTerms, findOccurrences, speakerPseudonyms, type Labels, type SpeakerInfo } from "../pseudonym/pseudonym";

export interface QuoteInput {
  /** The Markdown body and the selection in it. */
  body: string;
  from: number;
  to: number;
  speakers: readonly SpeakerInfo[];
  study: string;
  participant: string;
  locale: Locale;
  /** Set for a pseudonymised quote. */
  pseudonymise?: {
    own: readonly OwnTerm[];
    suggestions: ReadonlyMap<number, NameSuggestion>;
    labels: Labels;
  };
}

const HEAD_NAME = /^\*\*(.+?)\*\* \[/;

const MARKS: Record<Locale, [string, string]> = { de: ["„", "“"], en: ["“", "”"] };

/** What was said, as one line: no notes, no marks of uncertain words, no emphasis. */
export function quoteText(markdown: string): string {
  return withoutNotes(markdown)
    .replace(/<!--[\s\S]*$/, "")
    .replace(/^[\s\S]*?-->/, "")
    .replace(/==([^=\n]+)==/g, "$1")
    .replace(/==/g, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(^|[^\p{L}\p{N}])[*_]([^*_\n]+)[*_](?![\p{L}\p{N}])/gu, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

interface Part {
  name: string | null;
  time: number | null;
  text: string;
}

/** The selection cut into the turns it touches; heads are left out. */
function parts(body: string, from: number, to: number): Part[] {
  const [start, end] = from <= to ? [from, to] : [to, from];
  const turns = turnSpans(body);
  const touched = turnsBetween(turns, start, end);
  if (!touched) return [{ name: null, time: null, text: body.slice(start, end) }];
  const out: Part[] = [];
  // Text before the first head belongs to nobody.
  if (start < turns[0].headFrom) out.push({ name: null, time: null, text: body.slice(start, Math.min(end, turns[0].headFrom)) });
  for (let i = touched[0]; i <= touched[1]; i++) {
    const turn = turns[i];
    const text = body.slice(Math.max(start, turn.textFrom), Math.min(end, turn.textTo));
    const name = HEAD_NAME.exec(body.slice(turn.headFrom, turn.textFrom))?.[1] ?? null;
    out.push({ name, time: turn.time, text });
  }
  return out;
}

/** The quote with its source; null if the selection holds no words. */
export function buildQuote(input: QuoteInput): string | null {
  const [open, close] = MARKS[input.locale];
  let names = new Map<string, string>();
  let replace = (text: string) => text;
  if (input.pseudonymise) {
    const { own, suggestions, labels } = input.pseudonymise;
    const pseudonyms = speakerPseudonyms(input.speakers, input.participant, labels);
    names = new Map(input.speakers.map((s, i) => [s.name, pseudonyms[i]]));
    const terms = buildTerms({
      speakers: input.speakers,
      participant: input.participant,
      suggestions,
      hints: [],
      entities: [],
      own,
      labels,
    });
    const byId = new Map(terms.map((t) => [t.id, t]));
    replace = (text) => {
      let out = text;
      for (const o of findOccurrences(text, terms).reverse()) {
        out = `${out.slice(0, o.start)}[${byId.get(o.termId)?.placeholder ?? ""}]${out.slice(o.end)}`;
      }
      return out;
    };
  }
  const who = (name: string | null) => (name === null ? null : (names.get(name) ?? (input.pseudonymise ? null : name)));

  const said = parts(input.body, input.from, input.to)
    .map((p) => ({ ...p, text: replace(quoteText(p.text)) }))
    .filter((p) => p.text !== "");
  if (said.length === 0) return null;
  const study = input.study.trim();

  if (said.length === 1) {
    const [p] = said;
    const source = [who(p.name), p.time === null ? null : formatTimestamp(p.time), study || null].filter(Boolean);
    return source.length > 0 ? `${open}${p.text}${close}\n— ${source.join(", ")}` : `${open}${p.text}${close}`;
  }
  const lines = said.map((p) => {
    const head = [who(p.name), p.time === null ? null : `[${formatTimestamp(p.time)}]`].filter(Boolean).join(" ");
    return head ? `${head}: ${open}${p.text}${close}` : `${open}${p.text}${close}`;
  });
  return study ? `${lines.join("\n")}\n— ${study}` : lines.join("\n");
}
