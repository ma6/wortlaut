// The transcript format, version 1 (#82), as a list a test can check:
// every front matter field Wortlaut writes, its kind, allowed values and
// the version it came with. The description for people is docs/format.md;
// format.test.ts keeps the export, this list and that file in step.
// Within a version, fields and values are only ever added.

export type Kind =
  /** Any text. */
  | "text"
  /** `hh:mm:ss` */
  | "time"
  /** `YYYY-MM-DD` */
  | "date"
  /** ISO 8601 with offset, e.g. `2026-12-14T17:30:00+01:00`. */
  | "datetime"
  | "integer"
  | "number"
  | "boolean"
  /** A list of texts. */
  | "texts"
  /** A list of maps; their fields follow as `name[].field`. */
  | "list"
  /** A map; its fields follow as `name.field`. */
  | "map";

export interface Field {
  /** `title`, `speakers[].name`, `transcription.reading_aids.pauses_from` … */
  path: string;
  kind: Kind;
  /** Always there in a file Wortlaut wrote. */
  required?: boolean;
  /** The only values, for codes like roles and modes. */
  values?: readonly string[];
  /** The Wortlaut version that first wrote it. */
  since: string;
}

export const FORMAT_FIELDS: readonly Field[] = [
  { path: "title", kind: "text", required: true, since: "0.1.0" },
  { path: "pseudonymized", kind: "boolean", since: "0.1.0" },
  { path: "study", kind: "text", since: "0.1.0" },
  { path: "participant", kind: "text", since: "0.1.0" },
  { path: "moderator", kind: "text", since: "0.1.0" },
  { path: "recorded", kind: "date", since: "0.1.0" },
  { path: "source", kind: "text", since: "0.1.0" },
  { path: "source_title", kind: "text", since: "0.2.0" },
  { path: "source_channel", kind: "text", since: "0.2.0" },
  { path: "duration", kind: "time", since: "0.1.0" },
  { path: "language", kind: "text", since: "0.1.0" },
  { path: "languages", kind: "texts", since: "0.2.0" },
  { path: "speakers", kind: "list", since: "0.1.0" },
  { path: "speakers[].name", kind: "text", since: "0.1.0" },
  { path: "speakers[].role", kind: "text", values: ["moderator", "participant", "observer"], since: "0.1.0" },
  { path: "speakers[].language", kind: "text", since: "0.2.0" },
  { path: "speakers[].talk_time", kind: "time", since: "0.1.0" },
  { path: "speakers[].talk_share", kind: "number", since: "0.1.0" },
  { path: "transcription", kind: "map", required: true, since: "0.1.0" },
  { path: "transcription.format", kind: "integer", required: true, values: ["1"], since: "0.7.0" },
  { path: "transcription.profile", kind: "text", since: "0.1.0" },
  { path: "transcription.profile_id", kind: "text", since: "0.5.1" },
  { path: "transcription.model", kind: "text", since: "0.1.0" },
  { path: "transcription.mode", kind: "text", values: ["verbatim", "smoothed"], since: "0.1.0" },
  { path: "transcription.glossary", kind: "texts", since: "0.1.0" },
  { path: "transcription.reading_aids", kind: "map", since: "0.1.0" },
  { path: "transcription.reading_aids.uncertain_below", kind: "number", since: "0.1.0" },
  { path: "transcription.reading_aids.pauses_from", kind: "number", since: "0.1.0" },
  { path: "transcription.diarization", kind: "text", since: "0.1.0" },
  { path: "transcription.mixed_languages", kind: "boolean", since: "0.2.0" },
  { path: "transcription.removed_phrases", kind: "integer", since: "0.6.0" },
  { path: "transcription.imported_from", kind: "text", values: ["vtt", "google-meet", "text"], since: "0.3.0" },
  { path: "transcription.timing", kind: "text", values: ["exact", "approximate", "none"], since: "0.3.0" },
  { path: "transcription.app", kind: "text", since: "0.1.0" },
  { path: "transcription.created", kind: "datetime", since: "0.1.0" },
  { path: "pseudonyms", kind: "list", since: "0.1.0" },
  { path: "pseudonyms[].term", kind: "text", since: "0.1.0" },
  { path: "pseudonyms[].placeholder", kind: "text", since: "0.1.0" },
];

/** Whether a value read with YAML 1.1 is of the kind. */
export function hasKind(value: unknown, kind: Kind): boolean {
  switch (kind) {
    case "text":
      return typeof value === "string";
    case "time":
      return typeof value === "string" && /^\d{2,}:\d{2}:\d{2}$/.test(value);
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "datetime":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/.test(value);
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "texts":
      return Array.isArray(value) && value.every((v) => typeof v === "string");
    case "list":
      return Array.isArray(value) && value.every((v) => typeof v === "object" && v !== null && !Array.isArray(v));
    case "map":
      return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}

/** Every field of a front matter as `[path, value]`, lists as `name[].field`. */
export function fieldsOf(front: Record<string, unknown>, prefix = ""): [string, unknown][] {
  const out: [string, unknown][] = [];
  for (const [key, value] of Object.entries(front)) {
    const path = prefix + key;
    out.push([path, value]);
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "object" && item !== null && !Array.isArray(item)) {
          out.push(...fieldsOf(item as Record<string, unknown>, `${path}[].`));
        }
      }
    } else if (typeof value === "object" && value !== null) {
      out.push(...fieldsOf(value as Record<string, unknown>, `${path}.`));
    }
  }
  return out;
}
