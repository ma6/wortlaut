// The facts of a transcript that go along to Notion (as database columns) and
// Confluence (as page properties and labels), #75–#77. Empty ones are left
// out (pure, unit-tested).

import type { Meta } from "../../document/frontmatter";
import { parseTimestamp } from "../../format";

export const FIELD_KEYS = [
  "title",
  "study",
  "participant",
  "moderator",
  "recorded",
  "duration",
  "language",
  "speakers",
  "pseudonymized",
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export interface Field {
  key: FieldKey;
  /** As text, for text columns and tables. */
  text: string;
  /** `YYYY-MM-DD`, for date columns. */
  date?: string;
  /** Minutes for the duration, for number columns. */
  number?: number;
  /** Several values, for multi-select columns. */
  list?: string[];
  /** Yes or no, for checkbox columns. */
  bool?: boolean;
}

/** The fields of a transcript; `title` replaces the one in the front matter. */
export function transcriptFields(meta: Meta, title = meta.title): Field[] {
  const out: Field[] = [];
  const add = (field: Field) => {
    if (field.text.trim() !== "") out.push({ ...field, text: field.text.trim() });
  };
  add({ key: "title", text: title });
  add({ key: "study", text: meta.study });
  add({ key: "participant", text: meta.participant });
  add({ key: "moderator", text: meta.moderator });
  if (/^\d{4}-\d{2}-\d{2}$/.test(meta.recorded)) add({ key: "recorded", text: meta.recorded, date: meta.recorded });
  const seconds = meta.duration ? parseTimestamp(meta.duration) : null;
  if (meta.duration && seconds !== null) {
    add({ key: "duration", text: meta.duration, number: Math.round(seconds / 60) });
  }
  if (meta.language) add({ key: "language", text: meta.language });
  const names = [...new Set(meta.speakers.map((s) => s.name.trim()).filter((n) => n !== ""))];
  if (names.length > 0) add({ key: "speakers", text: names.join(", "), list: names });
  out.push({ key: "pseudonymized", text: meta.pseudonymized ? "true" : "false", bool: meta.pseudonymized });
  return out;
}
