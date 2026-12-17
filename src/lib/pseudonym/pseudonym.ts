// Pseudonymisation (#12, pure, unit-tested): which terms to replace, where
// they occur in the text, and the pseudonymised copy of a transcript. The
// original file is never changed by this.

import type { Role } from "../export/people";
import { FrontMatter, type OwnTerm } from "../document/frontmatter";
import { withoutNotes } from "../document/annotate";
import type { NameSuggestion, Hint } from "../names/detect";

export type Source = "speaker" | "introduction" | "model" | "own";
export type EntityLabel = "person" | "organization" | "location";

export interface Term {
  id: string;
  /** Shown in the review list, e.g. "Søren Kühn". */
  label: string;
  /** Spellings to look for: full name, first name, last name … */
  variants: string[];
  /** Without brackets, e.g. "Moderation", "P07", "Firma". */
  placeholder: string;
  source: Source;
  /** For speakers: their index in the front matter. */
  speaker?: number;
  entity?: EntityLabel;
}

export interface Occurrence {
  id: string;
  termId: string;
  /** Offsets in the body. */
  start: number;
  end: number;
  match: string;
  before: string;
  after: string;
}

/** Words that stay when a name is split into first and last name. */
const PARTICLES = new Set(["von", "van", "de", "der", "den", "die", "la", "le", "da", "di", "del", "zu", "y", "bin", "al"]);

/** Labels in the language of the export. */
export interface Labels {
  roles: Record<Role, string>;
  /** "Person {letter}" for people who are not in the interview's speakers. */
  person: (letter: string) => string;
  organization: string;
  location: string;
  /** "Person {n}" for speakers without a role. */
  speaker: (n: number) => string;
  /** "Interview" or "Interview {participant}". */
  title: (participant: string) => string;
}

export interface SpeakerInfo {
  name: string;
  role: Role | null;
}

/**
 * One pseudonym per speaker: the participant ID for a participant if there
 * is one, otherwise the role, numbered when a role occurs more than once.
 */
export function speakerPseudonyms(speakers: readonly SpeakerInfo[], participant: string, labels: Labels): string[] {
  const participants = speakers.filter((s) => s.role === "participant").length;
  const base = speakers.map((s, i) => {
    if (s.role === "participant" && participant.trim() && participants === 1) return participant.trim();
    return s.role ? labels.roles[s.role] : labels.speaker(i + 1);
  });
  const total = new Map<string, number>();
  for (const b of base) total.set(b, (total.get(b) ?? 0) + 1);
  const seen = new Map<string, number>();
  return base.map((b) => {
    if ((total.get(b) ?? 0) < 2) return b;
    const n = (seen.get(b) ?? 0) + 1;
    seen.set(b, n);
    return `${b} ${n}`;
  });
}

/** "Łucja Wiśniewska" → full name, "Łucja", "Wiśniewska". */
export function nameVariants(name: string): string[] {
  const full = name.replace(/\s+/g, " ").trim();
  if (!full) return [];
  const parts = full.split(" ").filter((p) => p.length >= 2 && !PARTICLES.has(p.toLowerCase()) && !/^\p{P}+$/u.test(p));
  return [...new Set([full, ...(parts.length > 1 ? parts : [])])];
}

/** "Person 2": not a name, nothing to look for. */
function isDefaultName(name: string): boolean {
  return /^Person \d+$/.test(name.trim());
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const HEAD = /^\*\*.+?\*\* \[\d{2}:\d{2}:\d{2}\][ \t]*$/gm;

export interface TermInput {
  speakers: readonly SpeakerInfo[];
  participant: string;
  /** Names from introductions (#34): suggestions by speaker, plus all hints. */
  suggestions: ReadonlyMap<number, NameSuggestion>;
  hints: readonly Hint[];
  /** Entities from the model, if it ran. */
  entities: readonly { text: string; label: string }[];
  own: readonly OwnTerm[];
  labels: Labels;
}

function covered(terms: readonly Term[], text: string): boolean {
  const t = text.toLocaleLowerCase();
  return terms.some((term) =>
    term.variants.some((v) => {
      const x = v.toLocaleLowerCase();
      return x === t || ` ${t} `.includes(` ${x} `) || ` ${x} `.includes(` ${t} `);
    }),
  );
}

/** All terms to look for, speakers first, then own terms, then findings. */
export function buildTerms(input: TermInput): Term[] {
  const { speakers, labels } = input;
  const pseudonyms = speakerPseudonyms(speakers, input.participant, labels);
  const terms: Term[] = [];

  speakers.forEach((s, i) => {
    const names = [...(isDefaultName(s.name) ? [] : nameVariants(s.name))];
    const suggestion = input.suggestions.get(i);
    if (suggestion) names.push(...nameVariants(suggestion.name));
    const variants = [...new Set(names)];
    if (variants.length === 0) return;
    terms.push({
      id: `speaker-${i}`,
      label: isDefaultName(s.name) && suggestion ? suggestion.name : s.name,
      variants,
      placeholder: pseudonyms[i],
      source: "speaker",
      speaker: i,
    });
  });

  input.own.forEach((o, i) => {
    if (!o.term.trim()) return;
    terms.push({
      id: `own-${i}`,
      label: o.term,
      variants: [o.term.trim()],
      placeholder: o.placeholder.replace(/^\[|\]$/g, "").trim() || labels.person("?"),
      source: "own",
    });
  });

  let letter = 0;
  const nextLetter = () => String.fromCharCode(65 + (letter++ % 26));

  for (const hint of input.hints) {
    if (covered(terms, hint.name)) continue;
    terms.push({
      id: `intro-${terms.length}`,
      label: hint.name,
      variants: nameVariants(hint.name),
      placeholder: labels.person(nextLetter()),
      source: "introduction",
      entity: "person",
    });
  }

  for (const entity of input.entities) {
    const text = entity.text.replace(/\s+/g, " ").trim();
    if (text.length < 2 || covered(terms, text) || !looksLikeName(text)) continue;
    const label = (["person", "organization", "location"] as const).find((l) => l === entity.label);
    if (!label) continue;
    terms.push({
      id: `model-${terms.length}`,
      label: text,
      variants: label === "person" ? nameVariants(text) : [text],
      placeholder:
        label === "person" ? labels.person(nextLetter()) : label === "organization" ? labels.organization : labels.location,
      source: "model",
      entity: label,
    });
  }
  return terms;
}

/** Pronouns the model sometimes takes for people ("ich", "du", "Sie"). */
const PRONOUNS = new Set(
  (
    "ich du er sie es wir ihr mich dich ihn uns euch mir dir ihm ihnen man jemand " +
    "i you he she it we they me him her us them someone"
  ).split(" "),
);

/** Names, companies and places have a capital letter and are not pronouns. */
function looksLikeName(text: string): boolean {
  return /\p{Lu}/u.test(text) && !PRONOUNS.has(text.toLowerCase());
}

/**
 * Every place a term occurs in the body, outside the turn heads (those are
 * replaced as a whole). Longer spellings win; a possessive "s", "'s" or "'"
 * belongs to the match.
 */
export function findOccurrences(body: string, terms: readonly Term[]): Occurrence[] {
  const heads: [number, number][] = [];
  for (const m of body.matchAll(HEAD)) heads.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  const inHead = (at: number) => heads.some(([a, b]) => at >= a && at < b);

  const candidates: { term: Term; variant: string }[] = terms
    .flatMap((term) => term.variants.map((variant) => ({ term, variant })))
    .sort((a, b) => b.variant.length - a.variant.length);

  const taken: Occurrence[] = [];
  for (const { term, variant } of candidates) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escape(variant)}(?:['’]s|['’]|s)?(?![\\p{L}\\p{N}_])`, "gu");
    for (const m of body.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (inHead(start) || taken.some((o) => start < o.end && end > o.start)) continue;
      const lineStart = body.lastIndexOf("\n", start - 1) + 1;
      const lineEnd = body.indexOf("\n", end);
      const before = body.slice(Math.max(lineStart, start - 40), start);
      const after = body.slice(end, Math.min(lineEnd === -1 ? body.length : lineEnd, end + 40));
      taken.push({ id: `${term.id}@${start}`, termId: term.id, start, end, match: m[0], before, after });
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}

/** Texts for the name recognition model: sentences of the body, grouped. */
export function textsForModel(body: string, maxChars = 300): string[] {
  const lines = withoutNotes(body)
    .replace(HEAD, "")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sentences = lines.flatMap((l) => l.match(/[^.!?…]+[.!?…]*/gu) ?? [l]).map((s) => s.trim());
  const texts: string[] = [];
  let current = "";
  for (const s of sentences) {
    if (current && current.length + s.length + 1 > maxChars) {
      texts.push(current);
      current = "";
    }
    current = current ? `${current} ${s}` : s;
  }
  if (current) texts.push(current);
  return texts;
}

export interface PseudonymiseInput {
  /** The original file. */
  original: string;
  terms: readonly Term[];
  /** Occurrences to replace; all others stay. */
  accepted: readonly Occurrence[];
  labels: Labels;
}

/** The pseudonymised copy. The original text is only read. */
export function pseudonymise(input: PseudonymiseInput): string {
  const front = FrontMatter.parse(input.original);
  const meta = front.meta();
  const byId = new Map(input.terms.map((t) => [t.id, t]));
  let body = front.body;

  for (const o of [...input.accepted].sort((a, b) => b.start - a.start)) {
    const term = byId.get(o.termId);
    if (!term) continue;
    body = `${body.slice(0, o.start)}[${term.placeholder}]${body.slice(o.end)}`;
  }

  const pseudonyms = speakerPseudonyms(meta.speakers, meta.participant, input.labels);
  const heads = new Map(meta.speakers.map((s, i) => [s.name, pseudonyms[i]]));
  const names = meta.speakers.map((s) => s.name);
  const known = new Set(names);
  body = body.replace(/^\*\*(.+?)\*\*( \[\d{2}:\d{2}:\d{2}\][ \t]*)$/gm, (line, raw: string, rest: string) => {
    const name = raw.replace(/\\([\\*_[\]])/g, "$1");
    if (!known.has(name)) return line;
    return `**${heads.get(name)}**${rest}`;
  });

  meta.speakers.forEach((_, i) => front.setIn(["speakers", i, "name"], pseudonyms[i]));

  const replaced = input.terms.filter((t) => input.accepted.some((o) => o.termId === t.id));
  const mentions = (text: string) =>
    replaced.some((t) => t.variants.some((v) => text.toLocaleLowerCase().includes(v.toLocaleLowerCase()))) ||
    meta.speakers.some((s) => !isDefaultName(s.name) && nameVariants(s.name).some((v) => text.includes(v)));

  if (meta.moderator) {
    const index = meta.speakers.findIndex((s) => s.role === "moderator");
    front.setField("moderator", index >= 0 ? pseudonyms[index] : input.labels.roles.moderator);
  }
  const source = meta.source ?? "";
  const fromLink = /^https?:\/\//i.test(source);
  const stem = fromLink ? "" : source.replace(/\.[^.]+$/, "");
  // A video's title names what was recorded (#19): it goes like the address.
  const videoTitle = front.get(["source_title"]);
  const isVideoTitle = fromLink && (typeof videoTitle !== "string" || meta.title === videoTitle);
  if (meta.title && (mentions(meta.title) || (stem && meta.title.includes(stem)) || isVideoTitle)) {
    front.setField("title", input.labels.title(meta.participant));
  }
  front.deleteIn(["source"]);
  front.deleteIn(["source_title"]);
  front.deleteIn(["source_channel"]);
  front.deleteIn(["pseudonyms"]);
  const glossary = front.get(["transcription", "glossary"]);
  if (Array.isArray(glossary)) {
    const kept = glossary.filter((g) => typeof g === "string" && !mentions(g));
    if (kept.length === 0) front.deleteIn(["transcription", "glossary"]);
    else if (kept.length !== glossary.length) front.setIn(["transcription", "glossary"], kept);
  }
  front.setField("pseudonymized", true);
  // Work notes may name people and are not for others (#72).
  return front.compose(withoutNotes(body));
}
