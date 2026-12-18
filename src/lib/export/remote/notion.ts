// A transcript as a Notion page (#75): Notion-flavored Markdown in parts,
// and the column values of the database page (pure, unit-tested).
// Spec: https://developers.notion.com/guides/data-apis/notion-flavored-markdown

import type { Field, FieldKey } from "./fields";
import { splitLong, type Inline, type Paragraph, type Parts } from "./parts";

/** How words whisper was unsure about go along. */
export type Uncertain = "highlight" | "plain";

/** Notion takes at most 2000 characters per piece of text. */
const MAX_TEXT = 1800;
/** Turns per request: well below 1000 blocks and 500 KB per request. */
const TURNS_PER_PART = 80;
const CHARS_PER_PART = 60_000;

/** Characters with a meaning in Notion-flavored Markdown, as literal text. */
export function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<>~|$#]/g, "\\$&");
}

/** A line must not start like a list, quote or heading. */
const safeStart = (line: string) => line.replace(/^([-+]|\d+[.)])(?=\s)/, "\\$1").replace(/^>/, "\\>");

function inline(piece: Inline, uncertain: Uncertain): string {
  const text = escapeText(piece.text);
  switch (piece.kind) {
    case "uncertain":
      return uncertain === "highlight" ? `<span color="yellow_bg">${text}</span>` : text;
    case "mark":
    case "pause":
      return `<span color="gray">${text}</span>`;
    default:
      return text;
  }
}

function paragraph(p: Paragraph, uncertain: Uncertain): string[] {
  return splitLong(p, MAX_TEXT).map((piece) => safeStart(piece.map((x) => inline(x, uncertain)).join("").trim()));
}

/** A turn head: the name in bold and the time, like in Wortlaut. */
function head(speaker: string | null, time: string): string {
  return speaker ? `**${escapeText(speaker)}** \\[${time}\\]` : `\\[${time}\\]`;
}

/** The page body as Markdown parts to send one after the other (at least one). */
export function toNotionMarkdown(parts: Parts, uncertain: Uncertain): string[] {
  const out: string[] = [];
  let blocks: string[] = parts.intro.flatMap((p) => paragraph(p, uncertain));
  let turns = 0;
  let size = blocks.join("").length;
  const flush = () => {
    if (blocks.length > 0) out.push(blocks.join("\n\n"));
    blocks = [];
    turns = 0;
    size = 0;
  };
  for (const turn of parts.turns) {
    const lines = [head(turn.speaker, turn.time), ...turn.paragraphs.flatMap((p) => paragraph(p, uncertain))];
    const length = lines.join("").length;
    if (turns >= TURNS_PER_PART || (size + length > CHARS_PER_PART && blocks.length > 0)) flush();
    blocks.push(...lines);
    turns += 1;
    size += length;
  }
  flush();
  return out.length > 0 ? out : [""];
}

// --- Columns ---------------------------------------------------------------

/** Notion property types Wortlaut can fill. */
export const COLUMN_TYPES = ["title", "rich_text", "select", "multi_select", "date", "number", "checkbox"] as const;

export interface Column {
  name: string;
  type: string;
}

/** Fields that can go into a column; the title always goes into the title column. */
export type MappedKey = Exclude<FieldKey, "title">;
export const MAPPED_KEYS: readonly MappedKey[] = [
  "study",
  "participant",
  "moderator",
  "recorded",
  "duration",
  "language",
  "speakers",
  "pseudonymized",
];

/** Field → column name; a missing key is not sent. */
export type Mapping = Partial<Record<MappedKey, string>>;

const TYPES_FOR: Record<MappedKey, readonly string[]> = {
  study: ["select", "rich_text", "multi_select"],
  participant: ["rich_text", "select"],
  moderator: ["rich_text", "select", "multi_select"],
  recorded: ["date", "rich_text"],
  duration: ["number", "rich_text"],
  language: ["select", "rich_text", "multi_select"],
  speakers: ["multi_select", "rich_text"],
  pseudonymized: ["checkbox", "select", "rich_text"],
};

/** Columns a field fits into, by type. */
export function columnsFor(key: MappedKey, columns: readonly Column[]): Column[] {
  return columns.filter((c) => TYPES_FOR[key].includes(c.type));
}

const NAMES: Record<MappedKey, readonly string[]> = {
  study: ["studie", "study", "projekt", "project"],
  participant: ["teilnehmende person", "teilnehmende", "teilnehmer", "participant", "participant id", "p-id"],
  moderator: ["moderation", "moderator", "moderatorin", "interviewer"],
  recorded: ["datum", "aufnahmedatum", "aufgenommen", "date", "recorded", "recording date"],
  duration: ["dauer", "länge", "duration", "length"],
  language: ["sprache", "language"],
  speakers: ["personen", "sprechende", "speakers", "people"],
  pseudonymized: ["pseudonymisiert", "pseudonymized", "pseudonymised", "anonymisiert"],
};

/** A first mapping from the column names, in German or English. */
export function suggestMapping(columns: readonly Column[]): Mapping {
  const mapping: Mapping = {};
  for (const key of MAPPED_KEYS) {
    const fitting = columnsFor(key, columns);
    const match = NAMES[key]
      .map((name) => fitting.find((c) => c.name.trim().toLocaleLowerCase() === name))
      .find((c) => c !== undefined);
    if (match) mapping[key] = match.name;
  }
  return mapping;
}

const rich = (text: string) => [{ type: "text", text: { content: text.slice(0, 2000) } }];
/** Select options may not contain commas. */
const option = (text: string) => ({ name: text.replace(/,/g, " ").slice(0, 100).trim() });

function value(field: Field, type: string): unknown | null {
  switch (type) {
    case "title":
      return { title: rich(field.text) };
    case "rich_text":
      return { rich_text: rich(field.key === "pseudonymized" ? (field.bool ? "✓" : "–") : field.text) };
    case "select":
      return { select: option(field.key === "pseudonymized" ? (field.bool ? "✓" : "–") : field.text) };
    case "multi_select":
      return { multi_select: (field.list ?? [field.text]).map(option) };
    case "date":
      return field.date ? { date: { start: field.date } } : null;
    case "number":
      return field.number !== undefined ? { number: field.number } : null;
    case "checkbox":
      return field.bool !== undefined ? { checkbox: field.bool } : null;
    default:
      return null;
  }
}

export interface Properties {
  properties: Record<string, unknown>;
  /** Mapped columns the database does not have (any more). */
  missing: string[];
}

/** Column values for the new page: the title, then every mapped field that has a value. */
export function notionProperties(fields: readonly Field[], mapping: Mapping, columns: readonly Column[]): Properties {
  const properties: Record<string, unknown> = {};
  const missing: string[] = [];
  const titleColumn = columns.find((c) => c.type === "title");
  const title = fields.find((f) => f.key === "title");
  if (titleColumn && title) properties[titleColumn.name] = value(title, "title");
  for (const key of MAPPED_KEYS) {
    const name = mapping[key];
    if (!name) continue;
    const column = columns.find((c) => c.name === name);
    if (!column || !TYPES_FOR[key].includes(column.type)) {
      missing.push(name);
      continue;
    }
    const field = fields.find((f) => f.key === key);
    const v = field ? value(field, column.type) : null;
    if (v !== null) properties[column.name] = v;
  }
  return { properties, missing };
}

/** Column names for a database Wortlaut creates, in the language of the interface. */
export type ColumnNames = Record<FieldKey, string>;

/**
 * The columns of a new database for transcripts, and the mapping that goes
 * with them: every detail gets a column of the best type.
 */
export function databaseSchema(names: ColumnNames): { properties: Record<string, unknown>; mapping: Mapping } {
  const TYPE: Record<MappedKey, string> = {
    study: "select",
    participant: "rich_text",
    moderator: "rich_text",
    recorded: "date",
    duration: "number",
    language: "select",
    speakers: "multi_select",
    pseudonymized: "checkbox",
  };
  const properties: Record<string, unknown> = { [names.title]: { title: {} } };
  const mapping: Mapping = {};
  for (const key of MAPPED_KEYS) {
    const type = TYPE[key];
    properties[names[key]] = { [type]: type === "number" ? { format: "number" } : {} };
    mapping[key] = names[key];
  }
  return { properties, mapping };
}
