// Importing a transcript made elsewhere (#18): read, recognise, choose a
// profile, save as a Wortlaut transcript. The editor takes over from there.

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { ask, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { isoWithOffset } from "../format";
import { renderMarkdown } from "../export/markdown";
import { EMPTY_INTERVIEW } from "../export/interview";
import type { Person, Role } from "../export/people";
import { FrontMatter } from "../document/frontmatter";
import { exportedNames, writeExports } from "../export/write";
import { profileStore } from "../profiles/store.svelte";
import { AUTO_LANGUAGE, transcriptionOptions, type Profile } from "../profiles/profiles";
import { extensionOf, fileName } from "./text";
import { defaultTranscriptPath, safeFileName, shortPath } from "./importer.svelte";
import {
  guessLanguage,
  markdownToText,
  parseTranscript,
  rtfToText,
  toMerged,
  type ParsedTranscript,
} from "./transcripts";
import type { Merged } from "../transcribe/types";

export type TextImportPhase =
  | { name: "idle" }
  | { name: "reading"; source: string | null }
  | {
      name: "ready";
      /** The imported file; null when pasted. */
      path: string | null;
      parsed: ParsedTranscript;
      merged: Merged;
      people: Person[];
      saving: boolean;
      error: string | null;
    }
  | { name: "error"; path: string | null; message: string };

class TextImport {
  phase = $state<TextImportPhase>({ name: "idle" });
  profile = $state<Profile | null>(null);
  /** For the filler words in smoothed mode; null when unknown. */
  language = $state<string | null>(null);

  /** A Wortlaut transcript (front matter with `transcription`) is no import. */
  static isOwnTranscript(text: string): boolean {
    try {
      return FrontMatter.parse(text).get(["transcription"]) !== undefined;
    } catch {
      return false;
    }
  }

  /** Reads a file; returns false for a .md that is a Wortlaut transcript. */
  async openFile(path: string): Promise<boolean> {
    // An import that is not saved yet stays until the new file replaces it,
    // and only after asking (#83). A Wortlaut transcript leaves it alone.
    const pending = this.phase.name === "ready";
    if (!pending) this.phase = { name: "reading", source: path };
    let text: string;
    try {
      text = await invoke<string>("read_transcript_source", { path });
    } catch (error) {
      if (pending && !(await this.confirmDiscard())) return true;
      const code = (error as { code?: string })?.code ?? "unreadable";
      this.fail(path, t(`textImport.error.${code === "tooLarge" || code === "notFound" ? code : "unreadable"}`));
      return true;
    }
    const ext = extensionOf(path);
    if (ext === "md" && TextImport.isOwnTranscript(text)) {
      if (!pending) this.phase = { name: "idle" };
      return false;
    }
    if (pending && !(await this.confirmDiscard())) return true;
    if (ext === "md") text = markdownToText(text);
    if (ext === "rtf") text = rtfToText(text);
    await this.take(path, text);
    return true;
  }

  /** Asks before an import that is not saved yet is replaced (#83). */
  private confirmDiscard(): Promise<boolean> {
    return ask(t("textImport.discard.message"), {
      title: t("textImport.discard.title"),
      kind: "warning",
      okLabel: t("textImport.discard.confirm"),
      cancelLabel: t("textImport.discard.cancel"),
    });
  }

  /** Text pasted on the start page. */
  async openText(text: string): Promise<void> {
    await this.take(null, text);
  }

  private async take(path: string | null, text: string): Promise<void> {
    const parsed = parseTranscript(text);
    if (!parsed) {
      this.fail(path, t("textImport.error.empty"));
      return;
    }
    await profileStore.load();
    const profile = (this.profile && profileStore.get(this.profile.id)) || profileStore.preferred;
    this.profile = structuredClone($state.snapshot(profile)) as Profile;
    const { merged, names } = toMerged(parsed);
    const wanted = profile.options.language;
    this.language = wanted !== AUTO_LANGUAGE ? wanted : guessLanguage(parsed.turns.map((turn) => turn.text).join(" "));
    this.phase = {
      name: "ready",
      path,
      parsed,
      merged,
      people: names.map((name, speaker) => ({ speaker, name, role: this.roleFor(speaker) })),
      saving: false,
      error: null,
    };
    announce(t("textImport.ready", { count: parsed.turns.length }));
  }

  private roleFor(speaker: number): Role | null {
    const roles = this.profile?.options.roles ?? ["moderator"];
    return speaker < roles.length ? roles[speaker] : "participant";
  }

  chooseProfile(id: string): void {
    const profile = profileStore.get(id);
    if (!profile) return;
    this.profile = structuredClone($state.snapshot(profile)) as Profile;
    if (profile.options.language !== AUTO_LANGUAGE) this.language = profile.options.language;
    if (this.phase.name === "ready") {
      this.phase = { ...this.phase, people: this.phase.people.map((p) => ({ ...p, role: this.roleFor(p.speaker) })) };
    }
  }

  setRole(speaker: number, role: Role | null): void {
    if (this.phase.name !== "ready") return;
    this.phase = { ...this.phase, people: this.phase.people.map((p) => (p.speaker === speaker ? { ...p, role } : p)) };
  }

  setLanguage(language: string | null): void {
    this.language = language;
  }

  reset(): void {
    this.phase = { name: "idle" };
  }

  /** Asks where, writes the transcript and returns its path. */
  async save(): Promise<{ path: string; pseudonymize: boolean } | null> {
    const p = this.phase;
    if (p.name !== "ready" || p.saving || !this.profile) return null;
    let suggested = p.path
      ? defaultTranscriptPath(p.path)
      : `${safeFileName(p.parsed.title ?? "") || t("textImport.defaultName")}.md`;
    // A Markdown export would be overwritten by its own transcript.
    if (p.path && suggested === p.path) suggested = suggested.replace(/\.md$/i, ` (${t("textImport.suffix")}).md`);
    const chosen = await saveDialog({
      defaultPath: suggested,
      filters: [{ name: t("export.filterName"), extensions: ["md"] }],
    });
    if (!chosen) return null;
    const path = chosen.toLowerCase().endsWith(".md") ? chosen : `${chosen}.md`;
    if (path === p.path) {
      this.phase = { ...p, error: t("textImport.error.sameFile") };
      announce(t("textImport.error.sameFile"));
      return null;
    }

    const o = this.profile.options;
    const choices = transcriptionOptions(o);
    const timed = p.parsed.timing !== "none";
    this.phase = { ...p, saving: true, error: null };
    try {
      const content = renderMarkdown({
        transcript: { model: "", language: this.language, durationSeconds: p.parsed.durationSeconds ?? 0, segments: [] },
        merged: p.merged,
        people: p.people,
        interview: { ...EMPTY_INTERVIEW, study: o.study, moderator: o.moderator },
        options: choices,
        profile: this.profile.name,
        profileId: this.profile.id,
        sourcePath: p.path ?? "",
        imported: { format: p.parsed.format, timing: p.parsed.timing, title: p.parsed.title },
        appVersion: await getVersion(),
        created: isoWithOffset(new Date()),
        locale: i18n.locale,
      });
      await invoke<string>("write_transcript", { path, content, expectedHash: null });
      announce(t("export.saved", { path: shortPath(path) }));
      // Subtitles need times; without them only the text formats make sense.
      const formats = choices.extraFormats.filter((f) => timed || f === "txt");
      if (formats.length > 0) {
        const front = FrontMatter.parse(content);
        const written = await writeExports(
          {
            mdPath: path,
            body: front.body,
            title: front.meta().title,
            duration: p.parsed.durationSeconds ?? 0,
            ends: p.merged.turns.map((turn) => turn.end),
          },
          formats,
          "ask",
        ).catch(() => []);
        if (written.length > 0) announce(t("exportFormats.done", { names: exportedNames(written) }));
      }
      this.phase = { name: "idle" };
      return { path, pseudonymize: choices.pseudonymize };
    } catch (error) {
      const detail = (error as { detail?: unknown })?.detail;
      const message = t("export.failed", { detail: typeof detail === "string" ? detail : String(error) });
      if (this.phase.name === "ready") this.phase = { ...this.phase, saving: false, error: message };
      announce(message);
      return null;
    }
  }

  private fail(path: string | null, message: string): void {
    this.phase = { name: "error", path, message };
    announce(message);
  }
}

/** The name shown for the source: file name, or "pasted text". */
export function sourceLabel(path: string | null): string {
  return path ? fileName(path) : t("textImport.pasted");
}

export const textImport = new TextImport();
export const isOwnTranscript = TextImport.isOwnTranscript;
