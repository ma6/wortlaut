// Batch (#16): several recordings one after another with one profile. Each
// transcript is saved right away, without the review step of the single
// import; names and roles are set afterwards in the editor.

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { isoWithOffset } from "../format";
import { renderMarkdown } from "../export/markdown";
import { defaultPeople } from "../export/people";
import { EMPTY_INTERVIEW, recordingDate } from "../export/interview";
import { exportedNames, writeExports } from "../export/write";
import type { ExportFormat } from "../export/subtitles";
import { FrontMatter } from "../document/frontmatter";
import { addRecent } from "../document/session.svelte";
import { profileStore } from "../profiles/store.svelte";
import { AUTO_LANGUAGE, transcriptionOptions, type Profile } from "../profiles/profiles";
import { settings } from "../settings.svelte";
import { buildPrompt } from "../transcribe/prompt";
import { transcribeAndSeparate } from "../transcribe/pipeline";
import { toTranscribeError, transcribeErrorMessage } from "../transcribe/text";
import type { Detection, Options, TranscribeProgress } from "../transcribe/types";
import { errorMessage, extensionOf, fileName, toImportError } from "./text";
import type { PreparedAudio, ProbeResult, Source } from "./types";
import { batchTarget, candidates } from "./batch-paths";

export type BatchState =
  | { name: "waiting" }
  | { name: "running"; step: "preparing" | "transcribing"; ratio: number }
  | { name: "done"; path: string; tracks: number }
  | { name: "failed"; reason: string }
  | { name: "skipped"; reason: string }
  | { name: "cancelled" };

export interface BatchItem {
  path: string;
  state: BatchState;
}

/** How many " 2", " 3" … are tried before giving up. */
const MAX_CANDIDATES = 100;

class Batch {
  items = $state<BatchItem[]>([]);
  profileId = $state<string | null>(null);
  /** null: next to each recording. */
  folder = $state<string | null>(null);
  running = $state(false);
  private cancelled = false;
  private extensions: string[] = [];

  get profile(): Profile | undefined {
    return (this.profileId && profileStore.get(this.profileId)) || profileStore.list[0];
  }

  get finished(): boolean {
    return !this.running && this.items.length > 0 && this.items.every((i) => i.state.name !== "waiting");
  }

  async init(): Promise<() => void> {
    this.extensions = await invoke<string[]>("supported_extensions");
    return listen<TranscribeProgress>("transcribe://progress", (event) => {
      if (!this.running) return;
      this.update((s) => (s.name === "running" ? { ...s, step: "transcribing", ratio: event.payload.ratio } : s));
    });
  }

  /** A new list; unsupported files are listed as skipped right away. */
  async setFiles(paths: string[]): Promise<void> {
    if (this.running) return;
    if (this.extensions.length === 0) this.extensions = await invoke<string[]>("supported_extensions");
    await profileStore.load();
    if (!this.profileId || !profileStore.get(this.profileId)) this.profileId = profileStore.preferred.id;
    this.items = paths.map((path) => ({
      path,
      state: this.extensions.includes(extensionOf(path))
        ? { name: "waiting" }
        : { name: "skipped", reason: errorMessage({ code: "unsupportedType" }, this.extensions, i18n.locale) },
    }));
    this.folder = null;
  }

  clear(): void {
    if (!this.running) this.items = [];
  }

  /** Transcribes every waiting file; `separate` when the speaker models are there. */
  async start(separate: boolean): Promise<void> {
    const profile = this.profile;
    if (this.running || !profile) return;
    this.running = true;
    this.cancelled = false;
    // A second run picks up what was cancelled or failed before.
    this.items = this.items.map((item) =>
      item.state.name === "cancelled" || item.state.name === "failed" ? { ...item, state: { name: "waiting" } } : item,
    );
    const snapshot = structuredClone($state.snapshot(profile)) as Profile;
    announce(t("batch.started", { count: this.waiting().length }));
    for (const index of this.waiting()) {
      if (this.cancelled) break;
      await this.run(index, snapshot, separate);
    }
    this.items = this.items.map((item) =>
      item.state.name === "waiting" ? { ...item, state: { name: "cancelled" } } : item,
    );
    this.running = false;
    const done = this.items.filter((i) => i.state.name === "done").length;
    announce(t("batch.finished", { done, count: this.items.length }));
  }

  async cancel(): Promise<void> {
    if (!this.running) return;
    this.cancelled = true;
    await Promise.all([
      invoke("cancel_import"),
      invoke("cancel_transcription"),
      invoke("cancel_diarization"),
    ]).catch(() => {});
  }

  private waiting(): number[] {
    return this.items.flatMap((item, i) => (item.state.name === "waiting" ? [i] : []));
  }

  private current = -1;

  private update(change: (state: BatchState) => BatchState): void {
    const item = this.items[this.current];
    if (item) this.items[this.current] = { ...item, state: change(item.state) };
  }

  private set(state: BatchState): void {
    this.update(() => state);
  }

  private async run(index: number, profile: Profile, separate: boolean): Promise<void> {
    this.current = index;
    const path = this.items[index].path;
    const o = profile.options;
    this.set({ name: "running", step: "preparing", ratio: 0 });
    announce(t("batch.running", { name: fileName(path) }));

    let probe: ProbeResult;
    let audio: PreparedAudio;
    try {
      probe = await invoke<ProbeResult>("probe_file", { path });
      const source: Source = { location: { kind: "file", value: path }, track: 0, speaker: null };
      audio = await invoke<PreparedAudio>("prepare_audio", { source });
    } catch (error) {
      const e = toImportError(error);
      this.set(e.code === "cancelled" ? { name: "cancelled" } : { name: "failed", reason: errorMessage(e, this.extensions, i18n.locale) });
      return;
    }

    try {
      if (this.cancelled) throw { code: "cancelled" };
      const choices = transcriptionOptions(o);
      const { transcript, merged, mixed } = await transcribeAndSeparate({
        wavPath: audio.wavPath,
        speakers: o.speakers,
        separate,
        replacements: choices.replacements,
        mixed: choices.mixedLanguages
          ? {
              allowed: [...settings.inputLanguages],
              durationSeconds: audio.durationSeconds,
              prompt: (language) => buildPrompt(choices.mode, choices.glossary, language),
              cancelled: () => this.cancelled,
            }
          : null,
        options: async () => {
          let language = o.language === AUTO_LANGUAGE ? null : o.language;
          if (language === null) {
            const detection = await invoke<Detection>("detect_language", {
              wavPath: audio.wavPath,
              model: o.model,
              allowed: [...settings.inputLanguages],
            }).catch(() => null);
            language = detection?.language ?? null;
          }
          if (this.cancelled) throw { code: "cancelled" };
          const options: Options = { model: o.model, language, prompt: buildPrompt(choices.mode, choices.glossary, language) };
          return options;
        },
      });

      const content = renderMarkdown({
        transcript,
        merged,
        people: defaultPeople(merged, o.roles).map((person) => ({
          ...person,
          language: mixed?.speakerLanguages[person.speaker] ?? null,
        })),
        interview: {
          ...EMPTY_INTERVIEW,
          study: o.study,
          moderator: o.moderator,
          recorded: recordingDate(probe.creationTime, probe.modifiedMs),
        },
        options: choices,
        profile: profile.name,
        profileId: profile.id,
        sourcePath: path,
        appVersion: await getVersion(),
        created: isoWithOffset(new Date()),
        locale: i18n.locale,
      });
      const ends = merged.turns.map((turn) => turn.end);
      await this.save(path, content, choices.extraFormats, transcript.durationSeconds, ends, probe.audioTracks.length);
    } catch (error) {
      const e = toTranscribeError(error);
      this.set(
        e.code === "cancelled"
          ? { name: "cancelled" }
          : { name: "failed", reason: transcribeErrorMessage(e, o.model, i18n.locale) },
      );
    } finally {
      void invoke("discard_audio", { path: audio.wavPath }).catch(() => {});
    }
  }

  /** Writes the transcript and the extra formats; a failure here marks the file. */
  private async save(
    recording: string,
    content: string,
    formats: readonly ExportFormat[],
    duration: number,
    ends: number[],
    tracks: number,
  ): Promise<void> {
    let target: string;
    try {
      target = await this.freePath(batchTarget(recording, this.folder));
      await invoke<string>("write_transcript", { path: target, content, expectedHash: null });
    } catch (error) {
      this.set({ name: "failed", reason: t("batch.saveFailed", { detail: describe(error) }) });
      return;
    }
    void addRecent(target);
    this.set({ name: "done", path: target, tracks });
    announce(t("batch.saved", { name: fileName(target) }));
    if (formats.length === 0) return;
    try {
      const front = FrontMatter.parse(content);
      const written = await writeExports(
        { mdPath: target, body: front.body, title: front.meta().title, duration, ends },
        formats,
        "never",
      );
      if (written.length > 0) announce(t("exportFormats.done", { names: exportedNames(written) }));
    } catch (error) {
      announce(t("exportFormats.failed", { detail: describe(error) }));
    }
  }

  /** Existing files are never replaced: "P07.md", else "P07 2.md" … */
  private async freePath(path: string): Promise<string> {
    const options = candidates(path, MAX_CANDIDATES);
    const exists = await invoke<boolean[]>("files_exist", { paths: options });
    const free = options.find((_, i) => !exists[i]);
    if (!free) throw new Error(t("batch.noFreeName", { name: fileName(path) }));
    return free;
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  const detail = (error as { detail?: unknown })?.detail;
  return typeof detail === "string" ? detail : String((error as { code?: string })?.code ?? error);
}

export const batch = new Batch();
