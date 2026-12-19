// Front matter of a transcript: split off, read and change without losing
// anything. Order, comments and unknown keys stay; an unchanged block is
// written back as its original text (pure, unit-tested).

import { isMap, isSeq, parseDocument, type Document } from "yaml";
import type { Interview } from "../export/interview";
import { formatTimestamp } from "../format";
import { ROLES, type Role } from "../export/people";

export interface Split {
  /** The whole block including both `---` lines, or "" without one. */
  head: string;
  /** The YAML between the lines. */
  yaml: string | null;
  body: string;
}

const FRONT = /^---\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function splitDocument(text: string): Split {
  const match = FRONT.exec(text);
  if (!match) return { head: "", yaml: null, body: text };
  return { head: match[0], yaml: match[1] ?? "", body: text.slice(match[0].length) };
}

export interface Speaker {
  name: string;
  role: Role | null;
  talkTime: string | null;
  talkShare: number | null;
}

/** Top-level keys in the order the export writes them (#9). */
export const KEY_ORDER = [
  "title",
  "pseudonymized",
  "study",
  "participant",
  "moderator",
  "recorded",
  "source",
  "source_title",
  "source_channel",
  "duration",
  "language",
  "languages",
  "speakers",
  "transcription",
  "pseudonyms",
] as const;

/** A term to replace when pseudonymising (#12), kept in the original. */
export interface OwnTerm {
  term: string;
  placeholder: string;
}

/** The interview details, editable in the editor (#9). */
export type InterviewKey = keyof Interview;

/** Facts the editor shows; everything else stays untouched in the document. */
export interface Meta extends Interview {
  title: string;
  source: string | null;
  duration: string | null;
  language: string | null;
  model: string | null;
  /** Name of the profile it was transcribed with (#13); its glossary learns (#59). */
  profile: string | null;
  /** Its id (#64): stays when the profile is renamed. */
  profileId: string | null;
  speakers: Speaker[];
  /** A pseudonymised copy (#12): it has no playback (#25). */
  pseudonymized: boolean;
}

export class FrontMatter {
  private doc: Document;
  private changed = false;

  constructor(private readonly split: Split) {
    // YAML 1.1 as in the export, so "00:14:05" and "no" keep their quotes.
    this.doc = parseDocument(split.yaml ?? "", { version: "1.1" });
  }

  static parse(text: string): FrontMatter {
    return new FrontMatter(splitDocument(text));
  }

  get body(): string {
    return this.split.body;
  }

  get hasErrors(): boolean {
    return this.doc.errors.length > 0;
  }

  meta(): Meta {
    const str = (path: unknown[]) => {
      const v = this.doc.getIn(path);
      if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
      return v === undefined || v === null ? null : String(v);
    };
    return {
      title: str(["title"]) ?? "",
      study: str(["study"]) ?? "",
      participant: str(["participant"]) ?? "",
      moderator: str(["moderator"]) ?? "",
      recorded: str(["recorded"]) ?? "",
      source: str(["source"]),
      duration: str(["duration"]),
      language: str(["language"]),
      model: str(["transcription", "model"]),
      profile: str(["transcription", "profile"]),
      profileId: str(["transcription", "profile_id"]),
      pseudonymized: this.doc.get("pseudonymized") === true,
      speakers: this.speakerItems().map((_, i) => {
        const role = str(["speakers", i, "role"]);
        const share = this.doc.getIn(["speakers", i, "talk_share"]);
        return {
          name: str(["speakers", i, "name"]) ?? "",
          role: (ROLES as readonly string[]).includes(role ?? "") ? (role as Role) : null,
          talkTime: str(["speakers", i, "talk_time"]),
          talkShare: typeof share === "number" ? share : null,
        };
      }),
    };
  }

  setTitle(title: string): void {
    this.set(["title"], title);
  }

  /**
   * Sets a top-level field; empty text removes it. A new key goes where the
   * export would put it, unknown keys stay where they are.
   */
  setField(key: (typeof KEY_ORDER)[number], value: string | boolean | OwnTerm[] | string[] | null): void {
    const text = typeof value === "string" ? value.trim() : value;
    if (text === "" || text === null || (Array.isArray(text) && text.length === 0)) {
      if (this.doc.has(key)) {
        this.doc.delete(key);
        this.changed = true;
      }
      return;
    }
    if (this.doc.has(key) && !Array.isArray(text)) {
      this.set([key], text);
      return;
    }
    if (this.doc.has(key)) {
      this.doc.set(key, this.doc.createNode(text));
      this.changed = true;
      return;
    }
    if (!isMap(this.doc.contents)) this.doc.contents = this.doc.createNode({});
    const map = this.doc.contents;
    if (!isMap(map)) return;
    const later = new Set<string>(KEY_ORDER.slice(KEY_ORDER.indexOf(key) + 1));
    const at = map.items.findIndex((pair) => later.has(String((pair.key as { value?: unknown })?.value ?? pair.key)));
    const pair = this.doc.createPair(key, Array.isArray(text) ? this.doc.createNode(text) : text);
    if (at === -1) map.items.push(pair);
    else map.items.splice(at, 0, pair);
    this.changed = true;
  }

  /** Own terms for pseudonymising (#12); broken entries are skipped. */
  pseudonyms(): OwnTerm[] {
    const value = this.doc.toJS()?.pseudonyms;
    if (!Array.isArray(value)) return [];
    return value.flatMap((v: unknown) => {
      const { term, placeholder } = (v ?? {}) as Record<string, unknown>;
      return typeof term === "string" && term.trim() && typeof placeholder === "string"
        ? [{ term: term.trim(), placeholder: placeholder.trim() }]
        : [];
    });
  }

  /** Any value by path, e.g. ["transcription", "glossary"]. */
  get(path: unknown[]): unknown {
    const node = this.doc.getIn(path, true);
    return node && typeof node === "object" && "toJSON" in node
      ? (node as { toJSON: () => unknown }).toJSON()
      : this.doc.getIn(path);
  }

  setIn(path: unknown[], value: unknown): void {
    this.doc.setIn(path, typeof value === "object" && value !== null ? this.doc.createNode(value) : value);
    this.changed = true;
  }

  deleteIn(path: unknown[]): void {
    if (this.doc.hasIn(path)) {
      this.doc.deleteIn(path);
      this.changed = true;
    }
  }

  setRole(index: number, role: Role | null): void {
    if (role === null) {
      this.doc.deleteIn(["speakers", index, "role"]);
      this.changed = true;
    } else {
      this.set(["speakers", index, "role"], role);
    }
  }

  /**
   * Renames a person. Taking the name of someone else makes them one person:
   * the earlier entry stays and gets the speaking time of both.
   */
  renameSpeaker(index: number, name: string): void {
    const speakers = this.meta().speakers;
    const other = speakers.findIndex((s, i) => i !== index && s.name === name);
    if (other === -1) {
      this.set(["speakers", index, "name"], name);
      return;
    }
    const [keep, drop] = other < index ? [other, index] : [index, other];
    const a = speakers[keep];
    const b = speakers[drop];
    this.set(["speakers", keep, "name"], name);
    if (a.talkTime !== null && b.talkTime !== null) {
      this.set(["speakers", keep, "talk_time"], formatTimestamp(seconds(a.talkTime) + seconds(b.talkTime)));
    }
    if (a.talkShare !== null && b.talkShare !== null) {
      this.set(["speakers", keep, "talk_share"], Math.round((a.talkShare + b.talkShare) * 100) / 100);
    }
    if (a.role === null && b.role !== null) this.set(["speakers", keep, "role"], b.role);
    this.doc.deleteIn(["speakers", drop]);
    this.changed = true;
  }

  /** A new person at the end of the list (#93). */
  addSpeaker(name: string, timed: boolean): void {
    if (!isSeq(this.doc.get("speakers", true))) return;
    this.doc.addIn(
      ["speakers"],
      this.doc.createNode({ name, ...(timed ? { talk_time: formatTimestamp(0), talk_share: 0 } : {}) }),
    );
    this.changed = true;
  }

  removeSpeaker(index: number): void {
    this.deleteIn(["speakers", index]);
  }

  /** Speaking time and share (#93); only where the file has them. */
  setTalk(index: number, time: string | null, share: number | null): void {
    const current = this.meta().speakers[index];
    if (!current) return;
    if (time !== null && current.talkTime !== null) this.set(["speakers", index, "talk_time"], time);
    if (share !== null && current.talkShare !== null) this.set(["speakers", index, "talk_share"], share);
  }

  /** The front matter block as text: the original if nothing changed. */
  toString(): string {
    if (!this.changed) return this.split.head;
    const yaml = this.doc.toString({ lineWidth: 0 });
    const newline = this.split.head.includes("\r\n") ? "\r\n" : "\n";
    return `---${newline}${yaml}---${newline}`;
  }

  /** The whole file with the given body. */
  compose(body: string): string {
    return this.toString() + body;
  }

  private set(path: unknown[], value: unknown): void {
    if (this.doc.getIn(path) === value) return;
    this.doc.setIn(path, value);
    this.changed = true;
  }

  private speakerItems(): unknown[] {
    const node = this.doc.get("speakers", true);
    return isSeq(node) ? node.items.filter((item) => isMap(item)) : [];
  }
}

function seconds(time: string): number {
  return time.split(":").reduce((sum, part) => sum * 60 + (Number(part) || 0), 0);
}
