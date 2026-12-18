// The review before saving a pseudonymised copy (#12): findings in the
// text, each one taken or left out, own terms, then the save dialog.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { announce } from "../announcer.svelte";
import { t } from "../i18n/index.svelte";
import { FrontMatter, type OwnTerm } from "../document/frontmatter";
import type { DocumentSession } from "../document/session.svelte";
import { findHints, suggestNames } from "../names/detect";
import { turnsFromBody } from "../names/turns";
import { fileStem } from "../export/markdown";
import { ROLES, type Role } from "../export/people";
import { modelStore } from "../models/store.svelte";
import {
  buildTerms,
  findOccurrences,
  pseudonymise,
  textsForModel,
  type Labels,
  type Occurrence,
  type Term,
} from "./pseudonym";

export type ModelRun =
  | { state: "missing" }
  | { state: "running"; ratio: number }
  | { state: "done"; count: number }
  | { state: "failed" };

interface Entity {
  index: number;
  text: string;
  label: string;
  probability: number;
}

export function pseudonymLabels(): Labels {
  return {
    roles: Object.fromEntries(ROLES.map((r) => [r, t(`people.roles.${r}`)])) as Record<Role, string>,
    person: (letter) => t("pseudonym.placeholder.person", { letter }),
    organization: t("pseudonym.placeholder.organization"),
    location: t("pseudonym.placeholder.location"),
    speaker: (number) => t("transcribe.speakers.person", { number }),
    title: (participant) =>
      participant ? t("pseudonym.title.withId", { participant }) : t("pseudonym.titleWithoutId"),
  };
}

/** `<name>-pseudonym.md` next to the transcript. */
export function pseudonymPath(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return `${path.slice(0, cut + 1)}${fileStem(path)}-pseudonym.md`;
}

export class Review {
  terms = $state<Term[]>([]);
  occurrences = $state<Occurrence[]>([]);
  /** Occurrences the user left out, by id. */
  excluded = $state<Set<string>>(new Set());
  /** Placeholders the user changed, by term label. */
  placeholders = $state<Record<string, string>>({});
  model = $state<ModelRun>({ state: "missing" });
  saving = $state(false);
  savedPath = $state<string | null>(null);
  error = $state<string | null>(null);

  private entities: Entity[] = [];
  private stop: (() => void) | null = null;

  constructor(readonly session: DocumentSession) {
    this.rebuild();
  }

  get modelInstalled(): boolean {
    return modelStore.entries.find((e) => e.key === "names")?.status.state === "installed";
  }

  /** Runs the name recognition if it is installed. */
  async start(): Promise<void> {
    if (!this.modelInstalled) {
      this.model = { state: "missing" };
      return;
    }
    this.model = { state: "running", ratio: 0 };
    announce(t("pseudonym.model.running"));
    const stop = await listen<{ ratio: number }>("names://progress", (e) => {
      if (this.model.state === "running") this.model = { state: "running", ratio: e.payload.ratio };
    });
    this.stop = stop;
    try {
      const body = FrontMatter.parse(this.session.content()).body;
      this.entities = await invoke<Entity[]>("find_entities", { texts: textsForModel(body) });
      this.rebuild();
      const count = this.terms.filter((term) => term.source === "model").length;
      this.model = { state: "done", count };
      announce(t("pseudonym.model.done", { count }));
    } catch {
      this.model = { state: "failed" };
    } finally {
      stop();
      this.stop = null;
    }
  }

  dispose(): void {
    this.stop?.();
  }

  /** Terms and occurrences from the current text; decisions stay. */
  rebuild(): void {
    const front = FrontMatter.parse(this.session.content());
    const meta = front.meta();
    const turns = turnsFromBody(front.body, meta.speakers.map((s) => s.name));
    const terms = buildTerms({
      speakers: meta.speakers,
      participant: meta.participant,
      suggestions: suggestNames(turns, meta.language),
      hints: findHints(turns, meta.language),
      entities: this.entities,
      own: front.pseudonyms(),
      labels: pseudonymLabels(),
    });
    for (const term of terms) {
      const changed = this.placeholders[term.label];
      if (changed && term.source !== "speaker") term.placeholder = changed;
    }
    this.terms = terms;
    this.occurrences = findOccurrences(front.body, terms);
  }

  occurrencesOf(term: Term): Occurrence[] {
    return this.occurrences.filter((o) => o.termId === term.id);
  }

  isTaken(o: Occurrence): boolean {
    return !this.excluded.has(o.id);
  }

  toggle(o: Occurrence, take: boolean): void {
    const next = new Set(this.excluded);
    if (take) next.delete(o.id);
    else next.add(o.id);
    this.excluded = next;
  }

  toggleTerm(term: Term, take: boolean): void {
    const next = new Set(this.excluded);
    for (const o of this.occurrencesOf(term)) {
      if (take) next.delete(o.id);
      else next.add(o.id);
    }
    this.excluded = next;
  }

  setPlaceholder(term: Term, placeholder: string): void {
    const clean = placeholder.replace(/^\[|\]$/g, "").trim();
    if (!clean || term.source === "speaker") return;
    if (term.source === "own") {
      const own = this.session.ownTerms.map((o) => (o.term === term.label ? { ...o, placeholder: clean } : o));
      this.session.setOwnTerms(own);
    }
    this.placeholders = { ...this.placeholders, [term.label]: clean };
    this.rebuild();
  }

  /** Adds a term of your own; it is kept in the transcript for next time. */
  addTerm(term: string, placeholder: string): void {
    const own: OwnTerm = { term: term.trim(), placeholder: placeholder.replace(/^\[|\]$/g, "").trim() };
    if (!own.term || !own.placeholder) return;
    const rest = this.session.ownTerms.filter((o) => o.term !== own.term);
    this.session.setOwnTerms([...rest, own]);
    this.rebuild();
  }

  removeTerm(term: Term): void {
    if (term.source !== "own") return;
    this.session.setOwnTerms(this.session.ownTerms.filter((o) => o.term !== term.label));
    this.rebuild();
  }

  get takenCount(): number {
    return this.occurrences.filter((o) => this.isTaken(o)).length;
  }

  /**
   * Asks where and writes the copy. The transcript itself stays as it is.
   * The path of the copy, or null if cancelled or failed.
   */
  async save(): Promise<string | null> {
    if (this.saving) return null;
    this.error = null;
    const chosen = await saveDialog({
      defaultPath: pseudonymPath(this.session.path),
      filters: [{ name: t("export.filterName"), extensions: ["md"] }],
    });
    if (!chosen) return null;
    const path = chosen.toLowerCase().endsWith(".md") ? chosen : `${chosen}.md`;
    if (path === this.session.path) {
      this.error = t("pseudonym.sameFile");
      announce(this.error);
      return null;
    }
    this.saving = true;
    try {
      const content = pseudonymise({
        original: this.session.content(),
        terms: this.terms,
        accepted: this.occurrences.filter((o) => this.isTaken(o)),
        labels: pseudonymLabels(),
      });
      await invoke("write_transcript", { path, content, expectedHash: null });
      this.savedPath = path;
      return path;
    } catch (e) {
      this.error = t("pseudonym.failed", { detail: String((e as { detail?: unknown })?.detail ?? e) });
      announce(this.error);
      return null;
    } finally {
      this.saving = false;
    }
  }
}

