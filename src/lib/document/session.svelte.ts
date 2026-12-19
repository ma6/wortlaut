// The transcript open in the editor. The .md file is what counts: edits are
// saved 800 ms after the last change, changes made elsewhere are taken over
// when there is nothing unsaved, and a conflict is shown when there is.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { announce } from "../announcer.svelte";
import { t } from "../i18n/index.svelte";
import { fileName } from "../import/text";
import { setSetting, settings } from "../settings.svelte";
import type { Role } from "../export/people";
import type { Interview } from "../export/interview";
import { suggestNames, type NameSuggestion } from "../names/detect";
import { turnsFromBody } from "../names/turns";
import { FrontMatter, type Meta, type OwnTerm } from "./frontmatter";
import { withAdded, withMoved, withReplaced } from "./recent";
import { withLanguage } from "./retranscribe";
import { headSignature, type Assignment, type Problem, type Target } from "./assign";
import { moveTalk, type Talk } from "./talk";
import { parseTimestamp } from "../format";
import type { Mode } from "../options";

export const AUTOSAVE_MS = 800;
const MAX_RECENT = 10;

interface Loaded {
  content: string;
  hash: string;
}

interface DocumentError {
  code: "changedOnDisk" | "notFound" | "tooLarge" | "notAllowed" | "io";
  detail?: string;
}

function toError(e: unknown): DocumentError {
  if (typeof e === "object" && e !== null && "code" in e) return e as DocumentError;
  return { code: "io", detail: String(e) };
}

/** What the editor needs from the text component. */
export interface TextHandle {
  current(): string | null;
  replace(markdown: string): void;
  rename(from: string, to: string): void;
  assign(target: Target, duration: number | null): Assignment | Problem;
}

export type SaveState = "saved" | "pending" | "saving" | "failed";

/** New transcripts come in on top; known ones keep their place (#48). */
export async function addRecent(path: string): Promise<void> {
  await setSetting("recentTranscripts", withAdded(settings.recentTranscripts, path, MAX_RECENT));
}

/** A transcript saved under a new path keeps its place in the list. */
export async function replaceRecent(old: string, path: string): Promise<void> {
  await setSetting("recentTranscripts", withReplaced(settings.recentTranscripts, old, path, MAX_RECENT));
}

/** Reordered by the user (#48). */
export async function moveRecent(path: string, index: number): Promise<void> {
  await setSetting("recentTranscripts", withMoved(settings.recentTranscripts, path, index));
}

export async function removeRecent(path: string): Promise<void> {
  await setSetting(
    "recentTranscripts",
    settings.recentTranscripts.filter((p) => p !== path),
  );
}

/** A message for errors when opening a transcript. */
export function openErrorMessage(error: unknown, path: string): string {
  const e = toError(error);
  const name = fileName(path);
  switch (e.code) {
    case "notFound":
      return t("editor.error.notFound", { name });
    case "tooLarge":
      return t("editor.error.tooLarge", { name });
    case "notAllowed":
      return t("editor.error.notAllowed", { name });
    default:
      return t("editor.error.read", { name });
  }
}

export class DocumentSession {
  path = $state("");
  meta = $state<Meta>({
    title: "",
    study: "",
    participant: "",
    moderator: "",
    recorded: "",
    source: null,
    duration: null,
    language: null,
    model: null,
    profile: null,
    profileId: null,
    speakers: [],
    pseudonymized: false,
  });
  saveState = $state<SaveState>("saved");
  saveError = $state<string | null>(null);
  /** The file changed elsewhere while there were unsaved edits. */
  conflict = $state<Loaded | null>(null);
  /** The file is gone from its place (deleted or moved). */
  removed = $state(false);
  /** Names from the introductions (#34), by speaker index; found on loading. */
  nameSuggestions = $state<Map<number, NameSuggestion>>(new Map());

  private front!: FrontMatter;
  private body = "";
  private savedHash = "";
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private text: TextHandle | null = null;
  private stops: (() => void)[] = [];
  /** Speaking times by the order of heads (#93), so undo brings them back. */
  private talk = new Map<string, Talk[]>();
  /** People added by assigning (#93); undo takes them away again. */
  private added = new Set<string>();

  /** Opens a file; throws with the reason if it cannot be read. */
  static async open(path: string): Promise<DocumentSession> {
    const loaded = await invoke<Loaded>("read_transcript", { path });
    const session = new DocumentSession();
    session.path = path;
    session.load(loaded);
    await session.startWatching();
    void addRecent(path);
    return session;
  }

  attach(text: TextHandle): void {
    this.text = text;
  }

  /** Called by the editor after every change. */
  onBodyChange(markdown: string): void {
    // The editor reports a replaced text later as well (its listener is
    // debounced); that text is no edit.
    if (markdown === this.body) return;
    this.body = markdown;
    if (this.talk.size > 0) this.restoreTalk(this.talk.get(headSignature(markdown)));
    this.changed();
  }

  setTitle(title: string): void {
    this.front.setTitle(title);
    this.meta = this.front.meta();
    this.changed();
  }

  /** The latest text without front matter; a new text view starts from it. */
  currentBody(): string {
    return this.body;
  }

  /** The file as it would be saved now, with the latest text. */
  content(): string {
    return this.front.compose(this.body);
  }

  /** Own terms for pseudonymising (#12), kept in this file's front matter. */
  get ownTerms(): OwnTerm[] {
    return this.front.pseudonyms();
  }

  setOwnTerms(terms: OwnTerm[]): void {
    this.front.setField("pseudonyms", terms);
    this.meta = this.front.meta();
    this.changed();
  }

  /**
   * What a passage needs to be transcribed again like the rest (#60): mode,
   * glossary and reading aids from `transcription`; `timed` is false for
   * imports without real times.
   */
  transcriptionSettings(): {
    mode: Mode;
    glossary: string[];
    uncertainBelow: number | null;
    pausesFrom: number | null;
    timed: boolean;
  } {
    const get = (path: string[]) => this.front.get(["transcription", ...path]);
    const glossary = get(["glossary"]);
    const below = get(["reading_aids", "uncertain_below"]);
    const pauses = get(["reading_aids", "pauses_from"]);
    const timing = get(["timing"]);
    return {
      mode: get(["mode"]) === "smoothed" ? "smoothed" : "verbatim",
      glossary: Array.isArray(glossary) ? glossary.filter((g): g is string => typeof g === "string") : [],
      uncertainBelow: typeof below === "number" ? below : null,
      pausesFrom: typeof pauses === "number" ? pauses : null,
      timed: get(["imported_from"]) === undefined || timing === "exact",
    };
  }

  /** A language spoken in the transcript now (#60): `languages` lists all. */
  addLanguage(language: string): void {
    const current = this.front.get(["languages"]);
    const list = withLanguage(
      Array.isArray(current) ? current.filter((l): l is string => typeof l === "string") : [],
      this.meta.language,
      language,
    );
    if (list.length < 2) return;
    this.front.setField("languages", list);
    this.meta = this.front.meta();
    this.changed();
  }

  /** Study, participant ID, moderator, recording date (#9). */
  setInterview(change: Partial<Interview>): void {
    for (const [key, value] of Object.entries(change) as [keyof Interview, string][]) {
      this.front.setField(key, value);
    }
    this.meta = this.front.meta();
    this.changed();
  }

  setRole(index: number, role: Role | null): void {
    this.front.setRole(index, role);
    this.meta = this.front.meta();
    this.changed();
  }

  /** Renames in the front matter and in every turn head. */
  rename(index: number, name: string): void {
    const trimmed = name.trim();
    const old = this.meta.speakers[index]?.name;
    if (!trimmed || old === undefined || old === trimmed) return;
    const before = this.meta.speakers.length;
    this.forgetTalk();
    this.front.renameSpeaker(index, trimmed);
    this.meta = this.front.meta();
    // Merged people shift the indexes the suggestions refer to.
    if (this.meta.speakers.length !== before) this.nameSuggestions = new Map();
    // The text component reports the new body through onBodyChange.
    this.text?.rename(old, trimmed);
    this.changed();
  }

  /** A name changed in the text (#47): rename that person everywhere. */
  renameByName(from: string, to: string): void {
    const index = this.meta.speakers.findIndex((s) => s.name === from);
    if (index !== -1) this.rename(index, to);
  }

  /** Writes pending edits now, e.g. before another file is opened. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.dirty && !this.conflict && !this.removed) await this.save();
    else await this.saving;
  }

  async close(): Promise<void> {
    await this.flush();
    this.stops.forEach((stop) => stop());
    this.stops = [];
    await invoke("unwatch_transcript", { path: this.path }).catch(() => {});
  }

  /**
   * Saves the latest text and closes (#95). False, and still open, when
   * something would be lost: a conflict, a failed save or, unless
   * `evenIfRemoved`, a file that is gone from its place.
   */
  async closeSafely({ evenIfRemoved = false } = {}): Promise<boolean> {
    // The formatted view reports changes with a delay.
    const latest = this.text?.current();
    if (latest != null) this.onBodyChange(latest);
    await this.flush();
    if (this.removed ? !evenIfRemoved : this.conflict !== null || this.dirty) return false;
    await this.close();
    return true;
  }

  /** Conflict: take the version from the file, dropping the own edits. */
  takeFile(): void {
    if (!this.conflict) return;
    const file = this.conflict;
    this.conflict = null;
    this.reload(file);
    announce(t("editor.conflict.tookFile"));
  }

  /** Conflict: keep the own version and overwrite the file. */
  async keepMine(): Promise<void> {
    this.conflict = null;
    await this.save(true);
  }

  /** The file is gone: write it again at its place. */
  async saveAgain(): Promise<void> {
    this.removed = false;
    await this.save(true);
  }

  /** The file is gone: choose a new place. */
  async saveAs(): Promise<void> {
    const chosen = await saveDialog({
      defaultPath: this.path,
      filters: [{ name: t("export.filterName"), extensions: ["md"] }],
    });
    if (!chosen) return;
    const path = chosen.toLowerCase().endsWith(".md") ? chosen : `${chosen}.md`;
    const old = this.path;
    this.path = path;
    this.removed = false;
    this.conflict = null;
    await this.save(true);
    if (this.saveState === "saved") {
      await this.startWatching();
      await replaceRecent(old, path);
    }
  }

  /**
   * Gives the turn at the cursor, or the selected text, to a person (#93);
   * a name nobody has yet adds one. Returns who has it now, or why nothing
   * changed.
   */
  assign(target: Target): { name: string } | Problem {
    if (!this.text) return "noTurn";
    const duration = parseTimestamp(this.meta.duration ?? "");
    const people = this.meta.speakers;
    const before = people.map(({ name, talkTime, talkShare }) => ({ name, talkTime, talkShare }));
    const bodyBefore = this.text.current() ?? this.body;
    const result = this.text.assign(target, duration);
    if (typeof result === "string") return result;
    const { name } = result;
    const known = people.some((p) => p.name === name);
    if (!known) this.added.add(name);
    const timed = before.some((p) => p.talkTime !== null);
    const all = known
      ? before
      : [...before, { name, talkTime: timed ? "00:00:00" : null, talkShare: timed ? 0 : null }];
    const signature = headSignature(result.body);
    this.talk.set(headSignature(bodyBefore), before);
    const after = this.talk.get(signature) ?? moveTalk(all, result.moved, duration);
    this.talk.set(signature, after);
    this.restoreTalk(after);
    this.changed();
    return { name };
  }

  /** Sets the speaking times, and adds or removes people added by assigning. */
  private restoreTalk(talk: Talk[] | undefined): void {
    if (!talk) return;
    for (const { name, talkTime } of talk) {
      if (this.added.has(name) && !this.front.meta().speakers.some((s) => s.name === name)) {
        this.front.addSpeaker(name, talkTime !== null);
      }
    }
    for (const name of this.added) {
      const index = this.front.meta().speakers.findIndex((s) => s.name === name);
      if (index !== -1 && !talk.some((p) => p.name === name)) this.front.removeSpeaker(index);
    }
    const speakers = this.front.meta().speakers;
    for (const { name, talkTime, talkShare } of talk) {
      this.front.setTalk(speakers.findIndex((s) => s.name === name), talkTime, talkShare);
    }
    this.meta = this.front.meta();
  }

  /** Other names or another text: the remembered times no longer fit. */
  private forgetTalk(): void {
    this.talk.clear();
    this.added.clear();
  }

  private load(loaded: Loaded): void {
    this.forgetTalk();
    this.front = FrontMatter.parse(loaded.content);
    this.meta = this.front.meta();
    this.body = this.front.body;
    const names = this.meta.speakers.map((s) => s.name);
    this.nameSuggestions = suggestNames(turnsFromBody(this.body, names), this.meta.language);
    this.savedHash = loaded.hash;
    this.dirty = false;
    this.saveState = "saved";
  }

  private reload(loaded: Loaded): void {
    this.load(loaded);
    this.text?.replace(this.body);
  }

  private changed(): void {
    this.dirty = true;
    if (this.conflict || this.removed) return;
    this.saveState = "pending";
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), AUTOSAVE_MS);
  }

  /** `force` overwrites whatever is on disk (after the user chose so). */
  private async save(force = false): Promise<void> {
    await this.saving;
    if (!this.dirty && !force) return;
    const content = this.front.compose(this.body);
    this.dirty = false;
    this.saveState = "saving";
    this.saving = (async () => {
      try {
        this.savedHash = await invoke<string>("write_transcript", {
          path: this.path,
          content,
          expectedHash: force ? null : this.savedHash,
        });
        this.saveError = null;
        this.saveState = this.dirty ? "pending" : "saved";
      } catch (error) {
        this.dirty = true;
        const e = toError(error);
        if (e.code === "changedOnDisk") {
          await this.onChanged(true);
          this.saveState = "pending";
        } else {
          this.saveState = "failed";
          this.saveError = t("editor.error.save", { detail: e.detail ?? e.code });
          announce(this.saveError);
        }
      }
    })();
    await this.saving;
    this.saving = null;
    if (this.dirty && (this.saveState as SaveState) === "pending" && !this.conflict && !this.removed) this.changed();
  }

  private async startWatching(): Promise<void> {
    this.stops.forEach((stop) => stop());
    this.stops = await Promise.all([
      listen<{ path: string }>("document://changed", (e) => {
        if (e.payload.path === this.path) void this.onChanged();
      }),
      listen<{ path: string }>("document://removed", (e) => {
        if (e.payload.path === this.path) this.onRemoved();
      }),
    ]);
    await invoke("watch_transcript", { path: this.path });
  }

  private async onChanged(inSave = false): Promise<void> {
    // The event of our own save may come before the save has finished.
    if (!inSave) await this.saving;
    let loaded: Loaded;
    try {
      loaded = await invoke<Loaded>("read_transcript", { path: this.path });
    } catch (error) {
      if (toError(error).code === "notFound") this.onRemoved();
      return;
    }
    this.removed = false;
    // Our own save also reports a change.
    if (loaded.hash === this.savedHash) return;
    if (this.dirty) {
      this.conflict = loaded;
      clearTimeout(this.timer);
      this.saveState = "pending";
      announce(t("editor.conflict.title"));
    } else {
      this.reload(loaded);
    }
  }

  private onRemoved(): void {
    if (this.removed) return;
    this.removed = true;
    clearTimeout(this.timer);
    announce(t("editor.removed.title"));
  }
}
