// Front matter of a transcript: split off, read and change without losing
// anything. Order, comments and unknown keys stay; an unchanged block is
// written back as its original text (pure, unit-tested).

import { isMap, isSeq, parseDocument, type Document } from "yaml";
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

/** Facts the editor shows; everything else stays untouched in the document. */
export interface Meta {
  title: string;
  source: string | null;
  duration: string | null;
  language: string | null;
  model: string | null;
  speakers: Speaker[];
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
      return v === undefined || v === null ? null : String(v);
    };
    return {
      title: str(["title"]) ?? "",
      source: str(["source"]),
      duration: str(["duration"]),
      language: str(["language"]),
      model: str(["transcription", "model"]),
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
