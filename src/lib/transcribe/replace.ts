// Replacement rules (#59, pure, unit-tested): a term the recognition gets
// wrong again and again ("Kann Bann") is corrected once and remembered in
// the profile ("Kanban"). The rules apply to every later transcription and,
// on request, to the whole open transcript.

import type { Segment, Transcript, Word } from "./types";

export interface Replacement {
  /** What the recognition writes, one or more words. */
  from: string;
  /** What it should be. */
  to: string;
}

/** At most this many rules in a profile. */
export const MAX_REPLACEMENTS = 500;

const ARROW = /\s*(?:→|->|=>)\s*/;
const EDGE_PUNCT = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;

/** Lower case, inner spaces collapsed: the key two spellings share. */
export function replacementKey(text: string): string {
  return text.toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

/** Rules from text, one per line: `wrong → right` (also `->` or `=>`). */
export function parseReplacements(text: string): Replacement[] {
  const rules: Replacement[] = [];
  for (const line of text.split("\n")) {
    const [from, to, ...rest] = line.split(ARROW);
    if (rest.length > 0 || to === undefined) continue;
    const rule = clean({ from, to });
    if (rule) rules.push(rule);
  }
  return dedupe(rules);
}

export function formatReplacements(rules: readonly Replacement[]): string {
  return rules.map((r) => `${r.from} → ${r.to}`).join("\n");
}

/** A rule with trimmed words, or null when it changes nothing. */
export function clean(rule: Replacement): Replacement | null {
  const from = rule.from.replace(EDGE_PUNCT, "").replace(/\s+/g, " ").trim();
  const to = rule.to.replace(/\s+/g, " ").trim();
  if (!from || !to || from.length > 200 || to.length > 200 || from === to) return null;
  return { from, to };
}

/** Later rules win over earlier ones with the same `from`. */
function dedupe(rules: readonly Replacement[]): Replacement[] {
  const byKey = new Map<string, Replacement>();
  for (const r of rules) {
    byKey.delete(replacementKey(r.from));
    byKey.set(replacementKey(r.from), r);
  }
  return [...byKey.values()].slice(0, MAX_REPLACEMENTS);
}

/** The rules with `rule` added, or replacing one with the same `from`. */
export function withReplacement(rules: readonly Replacement[], rule: Replacement): Replacement[] {
  const cleaned = clean(rule);
  return cleaned ? dedupe([...rules, cleaned]) : [...rules];
}

/** Rules from a profile file; anything broken is left out. */
export function validReplacements(raw: unknown): Replacement[] | null {
  if (!Array.isArray(raw)) return null;
  const rules = raw.flatMap((r) => {
    if (typeof r !== "object" || r === null) return [];
    const { from, to } = r as Record<string, unknown>;
    if (typeof from !== "string" || typeof to !== "string") return [];
    const rule = clean({ from, to });
    return rule ? [rule] : [];
  });
  return dedupe(rules);
}

// --- In a fresh transcript -------------------------------------------------

const LEAD = /^[\p{P}\p{S}]*/u;
const TRAIL = /[\p{P}\p{S}]*$/u;

function core(text: string): { lead: string; core: string; trail: string } {
  const lead = LEAD.exec(text)?.[0] ?? "";
  const rest = text.slice(lead.length);
  const trail = TRAIL.exec(rest)?.[0] ?? "";
  return { lead, core: rest.slice(0, rest.length - trail.length), trail };
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `from` as a pattern: its words with any space between, not inside other words. */
function phrase(from: string): string {
  return from.trim().split(/\s+/).map(escape).join("\\s+");
}

function replaceWords(words: readonly Word[], rules: readonly { parts: string[]; to: string }[]): Word[] {
  const result: Word[] = [];
  let i = 0;
  outer: while (i < words.length) {
    for (const rule of rules) {
      const n = rule.parts.length;
      if (i + n > words.length) continue;
      const slice = words.slice(i, i + n);
      // Punctuation may stand before the first and after the last word only.
      const ok = slice.every((w, k) => {
        const c = core(w.text);
        if (k > 0 && c.lead) return false;
        if (k < n - 1 && c.trail) return false;
        return c.core.toLocaleLowerCase() === rule.parts[k];
      });
      if (!ok) continue;
      const first = core(slice[0].text);
      const last = core(slice[n - 1].text);
      result.push({
        start: slice[0].start,
        end: slice[n - 1].end,
        text: `${first.lead}${rule.to}${last.trail}`,
        probability: 1,
      });
      i += n;
      continue outer;
    }
    result.push(words[i]);
    i++;
  }
  return result;
}

/** Applies the rules to all words and segment texts; replaced words are certain. */
export function applyReplacements(transcript: Transcript, rules: readonly Replacement[]): Transcript {
  if (rules.length === 0) return transcript;
  // Longer phrases first, so "Kann Bann Board" wins over "Kann Bann".
  const prepared = rules
    .map((r) => ({ parts: replacementKey(r.from).split(" "), to: r.to, from: r.from }))
    .sort((a, b) => b.parts.length - a.parts.length);
  const segments: Segment[] = transcript.segments.map((s) => {
    let text = s.text;
    for (const r of prepared) {
      text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${phrase(r.from)}(?![\\p{L}\\p{N}])`, "giu"), r.to);
    }
    return { ...s, text, words: replaceWords(s.words, prepared) };
  });
  return { ...transcript, segments };
}

// --- In an open transcript -------------------------------------------------

const HEAD_LINE = /^(?:\*\*.+?\*\* )?\[\d{2}:\d{2}:\d{2}\][ \t]*$/;

function markdownPattern(from: string): RegExp {
  const words = phrase(from);
  // Marked as a whole (punctuation inside the marks stays) or plain.
  return new RegExp(
    `==([\\p{P}\\p{S}]*)${words}([\\p{P}\\p{S}]*)==|(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`,
    "giu",
  );
}

/** Replaces `from` everywhere in the text, not in the turn heads; marks around it go. */
export function replaceInMarkdown(body: string, from: string, to: string): { body: string; count: number } {
  const rule = clean({ from, to });
  if (!rule) return { body, count: 0 };
  const pattern = markdownPattern(rule.from);
  let count = 0;
  const lines = body.split("\n").map((line) => {
    if (HEAD_LINE.test(line)) return line;
    return line.replace(pattern, (_m, lead: string | undefined, trail: string | undefined) => {
      count++;
      return `${lead ?? ""}${rule.to}${trail ?? ""}`;
    });
  });
  return { body: lines.join("\n"), count };
}

/** How often `from` stands in the text, outside the turn heads. */
export function countInMarkdown(body: string, from: string): number {
  const cleaned = from.replace(EDGE_PUNCT, "").trim();
  if (!cleaned) return 0;
  const pattern = markdownPattern(cleaned);
  return body
    .split("\n")
    .filter((line) => !HEAD_LINE.test(line))
    .reduce((n, line) => n + (line.match(pattern)?.length ?? 0), 0);
}
