// State machine for one recording:
// idle → probing → (chooseTrack) → converting → ready → transcribing → transcribed,
// or error while opening. A failed or cancelled transcription returns to ready.

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { ask, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { formatPercent, isoWithOffset } from "../format";
import { fileStem, renderMarkdown } from "../export/markdown";
import { defaultPeople, type Person, type Role } from "../export/people";
import { DEFAULT_OPTIONS, type TranscriptionOptions } from "../options";
import { buildPrompt } from "../transcribe/prompt";
import { numbered, transcribeAndSeparate, type MixedResult } from "../transcribe/pipeline";
import { cleanTranscript } from "../transcribe/clean";
import { changedRegions, mainLanguage, regionsOverTime, replaceSegments } from "../transcribe/regions";
import { EMPTY_INTERVIEW, recordingDate, type Interview } from "../export/interview";
import { errorMessage, extensionOf, fileName, toImportError } from "./text";
import { toTranscribeError, transcribeErrorMessage } from "../transcribe/text";
import type { Detection, Merged, Options, Transcript, TranscribeProgress } from "../transcribe/types";
import { setSetting, settings, type WhisperModel } from "../settings.svelte";
import { profileStore } from "../profiles/store.svelte";
import {
  AUTO_LANGUAGE,
  changedFields,
  STANDARD_ID,
  transcriptionOptions,
  type Profile,
  type ProfileOptions,
} from "../profiles/profiles";
import type { ImportError, PreparedAudio, ProbeResult, ProgressEvent, Source } from "./types";
import { FrontMatter } from "../document/frontmatter";
import { exportedNames, writeExports } from "../export/write";
import { toLinkError, type Fetched, type LinkError, type LinkProgress } from "../link/types";

interface Prepared {
  path: string;
  probe: ProbeResult;
  source: Source;
  audio: PreparedAudio;
  /** The recording came from a link (#19); `path` is its download in the cache. */
  link: Fetched | null;
}

export type ImportPhase =
  | { name: "idle" }
  | { name: "downloading"; url: string; ratio: number | null }
  | { name: "probing"; path: string }
  | { name: "chooseTrack"; path: string; probe: ProbeResult }
  | { name: "converting"; path: string; probe: ProbeResult; track: number; ratio: number | null }
  | ({ name: "ready"; error: string | null } & Prepared)
  | ({
      name: "transcribing";
      options: Options;
      ratio: number;
      startedAt: number;
      /** Speaker separation: null if it does not run, 1 when done. */
      speakersRatio: number | null;
      /** Languages of the stretches (#60): null if not mixed, 1 when done. */
      languagesRatio: number | null;
    } & Prepared)
  | ({
      name: "transcribed";
      transcript: Transcript;
      merged: Merged;
      /** Speaker separation was wanted but failed. */
      speakersFailed: boolean;
      /** Languages per person (#27); needed to change one later. */
      mixed: MixedResult | null;
      /** A person's language was changed and their regions are transcribed again. */
      relanguage: { speaker: number; previous: string; ratio: number } | null;
      elapsedSeconds: number;
      people: Person[];
      /** The options this transcript was made with. */
      choices: TranscriptionOptions;
      /** Name of the profile they came from (#13). */
      profile: string | null;
      /** Id of that profile (#64). */
      profileId: string | null;
      /** Study, participant ID, moderator, recording date (#9). */
      interview: Interview;
      /** Interim state in the app cache until the first save, see document.rs. */
      interimId: string | null;
      /** Once saved, the .md file is what counts. */
      savedPath: string | null;
      savedHash: string | null;
      /** Changed since the last save. */
      dirty: boolean;
      /** Keep the downloaded audio next to the transcript (#19). */
      keepAudio: boolean;
      /** Where it was kept. */
      keptAudio: string | null;
      saving: boolean;
      saveError: string | null;
    } & Prepared)
  | { name: "error"; path: string | null; error: ImportError }
  | { name: "linkError"; url: string; error: LinkError };

/** Language detection for the prepared recording, see detect_language in Rust. */
export type DetectionState =
  | { state: "idle" }
  | { state: "detecting" }
  | { state: "detected"; detection: Detection }
  | { state: "failed" };

/** "auto" uses the detected language. */
export const AUTO = AUTO_LANGUAGE;

class Importer {
  phase = $state<ImportPhase>({ name: "idle" });
  detection = $state<DetectionState>({ state: "idle" });
  /** The input language chosen for this recording, or AUTO. */
  language = $state<string>(AUTO);
  /** Number of people for speaker separation; null means unknown. */
  speakers = $state<number | null>(2);
  /** Mode, glossary … for the next transcription. */
  options = $state<TranscriptionOptions>(structuredClone(DEFAULT_OPTIONS));
  /** Whisper model for the next transcription. */
  model = $state<WhisperModel>("large-v3-turbo");
  /** The profile the values came from; changes here leave it untouched. */
  profile = $state<Profile | null>(null);
  /** The language was picked by hand, not taken from the profile. */
  private languageTouched = false;
  private detecting: Promise<Detection | null> = Promise.resolve(null);
  private detectionRun = 0;
  extensions = $state<string[]>([]);
  private lastAnnouncedTenth = -1;
  private interimTimer: ReturnType<typeof setTimeout> | undefined;
  /** The download behind the current recording, if it came from a link. */
  private link: Fetched | null = null;
  /** "Keep the audio", chosen before or after transcribing (#19). */
  keepLinkAudio = $state(false);
  /** Cancel was pressed; checked between the steps of mixed languages. */
  private cancelRequested = false;

  async init(): Promise<() => void> {
    this.extensions = await invoke<string[]>("supported_extensions");
    const stops = await Promise.all([
      listen<ProgressEvent>("import://progress", (event) => this.onProgress(event.payload)),
      listen<TranscribeProgress>("transcribe://progress", (event) => this.onTranscribeProgress(event.payload)),
      listen<TranscribeProgress>("diarize://progress", (event) => this.onSpeakersProgress(event.payload.ratio)),
      listen<TranscribeProgress>("transcribe://detect-progress", (event) => this.onLanguagesProgress(event.payload.ratio)),
      listen<LinkProgress>("link://progress", (event) => {
        if (this.phase.name === "downloading") this.phase = { ...this.phase, ratio: event.payload.ratio };
      }),
    ]);
    return () => stops.forEach((stop) => stop());
  }

  /** Takes over all values of a profile for the next transcription (#13). */
  applyProfile(profile: Profile): void {
    const o = structuredClone($state.snapshot(profile.options)) as ProfileOptions;
    this.profile = structuredClone($state.snapshot(profile)) as Profile;
    this.options = transcriptionOptions(o);
    this.speakers = o.speakers;
    this.languageTouched = false;
    this.language = this.profileLanguage();
    this.setModel(o.model);
  }

  /** The preferred profile, once the profiles are read. */
  async applyPreferredProfile(): Promise<void> {
    await profileStore.load();
    this.applyProfile(profileStore.preferred);
  }

  chooseLanguage(code: string): void {
    this.language = code;
    this.languageTouched = true;
  }

  setModel(model: WhisperModel): void {
    if (model === this.model) return;
    this.model = model;
    // Detection may have failed for lack of the old model.
    if (this.phase.name === "ready" && this.detection.state === "failed") {
      const { language, languageTouched } = this;
      this.startDetection(this.phase.audio);
      if (languageTouched) this.chooseLanguage(language);
    }
  }

  /** The values as they would go into a profile. */
  current(): ProfileOptions | null {
    if (!this.profile) return null;
    return {
      ...(structuredClone($state.snapshot(this.options)) as TranscriptionOptions),
      language: this.languageTouched ? this.language : this.profile.options.language,
      model: this.model,
      speakers: this.speakers,
      roles: [...this.profile.options.roles],
      study: this.profile.options.study,
      moderator: this.profile.options.moderator,
    };
  }

  /** Fields changed for this recording only. */
  get changed(): Set<keyof ProfileOptions> {
    const current = this.current();
    return this.profile && current ? changedFields(this.profile.options, current) : new Set();
  }

  /** Writes the values changed here back into the profile; not "Standard" (#67). */
  async updateProfile(): Promise<void> {
    const current = this.current();
    if (!this.profile || !current || this.profile.id === STANDARD_ID) return;
    await profileStore.update(this.profile.id, { options: current });
    const saved = profileStore.get(this.profile.id);
    if (saved) this.profile = structuredClone($state.snapshot(saved)) as Profile;
  }

  /** Saves the values as a new profile and continues with it. */
  async saveAsProfile(name: string): Promise<Profile | null> {
    const current = this.current();
    if (!current) return null;
    const profile = await profileStore.create(name, current);
    this.profile = structuredClone(profile);
    this.languageTouched = false;
    return profile;
  }

  private profileLanguage(): string {
    const wanted = this.profile?.options.language ?? AUTO;
    if (wanted !== AUTO) return wanted;
    return this.detection.state === "detected" ? (this.detection.detection.language ?? AUTO) : AUTO;
  }

  /** Entry point for the file dialog and drag & drop. */
  async open(paths: string[]): Promise<void> {
    this.discardAudio();
    if (paths.length !== 1) {
      this.fail(null, { code: "multipleFiles" });
      return;
    }
    // Changes for the previous recording do not carry over.
    await profileStore.load();
    this.applyProfile((this.profile && profileStore.get(this.profile.id)) || profileStore.preferred);
    const path = paths[0];
    if (!this.extensions.includes(extensionOf(path))) {
      this.fail(path, { code: "unsupportedType" });
      return;
    }
    await this.probe(path);
  }

  /** A video from a link (#19): only its audio is downloaded, then it goes on as a file. */
  async openLink(url: string): Promise<void> {
    this.discardAudio();
    await profileStore.load();
    this.applyProfile((this.profile && profileStore.get(this.profile.id)) || profileStore.preferred);
    this.keepLinkAudio = false;
    this.phase = { name: "downloading", url: url.trim(), ratio: null };
    announce(t("link.downloading"));
    try {
      this.link = await invoke<Fetched>("fetch_link", { url: url.trim() });
    } catch (error) {
      const e = toLinkError(error);
      if (e.code === "cancelled") {
        this.phase = { name: "idle" };
        announce(t("link.cancelled"));
      } else {
        this.phase = { name: "linkError", url: url.trim(), error: e };
        announce(t(`link.error.${e.code}`));
      }
      return;
    }
    await this.probe(this.link.path);
  }

  async cancelLink(): Promise<void> {
    await invoke("cancel_link");
  }

  private async probe(path: string): Promise<void> {
    this.phase = { name: "probing", path };
    announce(t("import.probing"));
    try {
      const probe = await invoke<ProbeResult>("probe_file", { path });
      if (probe.audioTracks.length > 1) {
        this.phase = { name: "chooseTrack", path, probe };
        announce(t("import.chooseTrack.hint", { count: probe.audioTracks.length }));
      } else {
        await this.convert(path, probe, 0);
      }
    } catch (error) {
      this.fail(path, toImportError(error));
    }
  }

  async chooseTrack(track: number): Promise<void> {
    if (this.phase.name !== "chooseTrack") return;
    const { path, probe } = this.phase;
    try {
      await this.convert(path, probe, track);
    } catch (error) {
      this.fail(path, toImportError(error));
    }
  }

  async cancel(): Promise<void> {
    await invoke("cancel_import");
  }

  reset(): void {
    this.discardAudio();
    this.phase = { name: "idle" };
  }

  /**
   * Transcribes with the given model and the chosen or detected language.
   * Speaker separation runs at the same time on the CPU when `separate` is set.
   */
  async transcribe(model: string, separate: boolean): Promise<void> {
    if (this.phase.name !== "ready") return;
    const prepared = this.prepared();
    if (!prepared) return;
    const startedAt = Date.now();
    const choices = $state.snapshot(this.options) as TranscriptionOptions;
    const profile = this.profile ? ($state.snapshot(this.profile) as Profile) : null;
    const options: Options = { model, language: null, prompt: null };
    this.phase = {
      name: "transcribing",
      ...prepared,
      options,
      ratio: 0,
      startedAt,
      speakersRatio: separate ? 0 : null,
      languagesRatio: separate && choices.mixedLanguages ? 0 : null,
    };
    this.lastAnnouncedTenth = 0;
    this.cancelRequested = false;
    announce(t("transcribe.preparing"));

    try {
      const { transcript, merged, speakersFailed, mixed } = await transcribeAndSeparate({
        wavPath: prepared.audio.wavPath,
        speakers: this.speakers,
        separate,
        replacements: choices.replacements,
        mixed: choices.mixedLanguages
          ? {
              allowed: [...settings.inputLanguages],
              durationSeconds: prepared.audio.durationSeconds,
              prompt: (language) => buildPrompt(choices.mode, choices.glossary, language),
              cancelled: () => this.cancelRequested,
              onLanguagesDone: () => this.onLanguagesProgress(1),
            }
          : null,
        onSpeakersDone: () => this.onSpeakersProgress(1),
        onTranscribed: () => {
          if (this.phase.name === "transcribing" && this.phase.speakersRatio !== null && this.phase.speakersRatio < 1) {
            announce(t("transcribe.speakers.waiting"));
          }
        },
        // Detection and transcription share the model; let detection finish first.
        options: async () => {
          const detection = await this.detecting;
          options.language = this.language === AUTO ? (detection?.language ?? null) : this.language;
          options.prompt = buildPrompt(choices.mode, choices.glossary, options.language);
          return options;
        },
      });
      this.phase = {
        name: "transcribed",
        ...prepared,
        transcript,
        merged,
        speakersFailed,
        mixed,
        relanguage: null,
        elapsedSeconds: (Date.now() - startedAt) / 1000,
        people: defaultPeople(merged, profile?.options.roles).map((person) => ({
          ...person,
          language: mixed?.speakerLanguages[person.speaker] ?? null,
        })),
        choices,
        profile: profile?.name ?? null,
        profileId: profile?.id ?? null,
        interview: {
          ...EMPTY_INTERVIEW,
          study: profile?.options.study ?? "",
          moderator: profile?.options.moderator ?? "",
          recorded: prepared.link?.uploadDate ?? recordingDate(prepared.probe.creationTime, prepared.probe.modifiedMs),
        },
        interimId: crypto.randomUUID(),
        savedPath: null,
        savedHash: null,
        dirty: false,
        keepAudio: this.keepLinkAudio,
        keptAudio: null,
        saving: false,
        saveError: null,
      };
      void this.saveInterim();
      announce(t("transcribe.done.title"));
    } catch (error) {
      const e = toTranscribeError(error);
      if (e.code === "cancelled") {
        this.phase = { name: "ready", ...prepared, error: null };
        announce(t("transcribe.cancelled"));
      } else {
        const message = transcribeErrorMessage(e, options.model, i18n.locale);
        this.phase = { name: "ready", ...prepared, error: message };
        announce(message);
      }
    }
  }

  /** True if the transcript would be lost by opening another recording. */
  get unsaved(): boolean {
    const p = this.phase;
    return p.name === "transcribed" && (p.savedPath === null || p.dirty);
  }

  /** Asks before an unsaved transcript is dropped; true if it may go. */
  async confirmDiscard(): Promise<boolean> {
    if (!this.unsaved || this.phase.name !== "transcribed") return true;
    return ask(t("export.discard.message", { name: fileName(this.phase.path) }), {
      title: t("export.discard.title"),
      kind: "warning",
      okLabel: t("export.discard.confirm"),
      cancelLabel: t("export.discard.cancel"),
    });
  }

  setName(speaker: number, name: string): void {
    this.updatePerson(speaker, { name });
  }

  setRole(speaker: number, role: Role | null): void {
    this.updatePerson(speaker, { role });
  }

  /**
   * Changes a person's language (#27) and transcribes the regions that change
   * again. On failure or cancel the language goes back.
   */
  async setLanguage(speaker: number, language: string): Promise<void> {
    const p = this.phase;
    if (p.name !== "transcribed" || !p.mixed || p.relanguage) return;
    const previous = p.mixed.speakerLanguages[speaker];
    if (!previous || previous === language) return;
    const speakerLanguages = { ...p.mixed.speakerLanguages, [speaker]: language };
    const fallback = p.transcript.language ?? language;
    // Stretches detected in another language keep it (#60).
    const regions = regionsOverTime(
      p.mixed.diarization.segments,
      new Map(numbered(speakerLanguages)),
      p.mixed.chunks ?? [],
      p.mixed.detections ?? [],
      p.transcript.durationSeconds,
      fallback,
      settings.inputLanguages,
    );
    const changed = changedRegions(p.mixed.regions, regions);
    this.updatePerson(speaker, { language });
    if (changed.length === 0) {
      this.finishRelanguage({ ...p.mixed, speakerLanguages, regions }, null);
      return;
    }
    if (this.phase.name !== "transcribed") return;
    this.phase = { ...this.phase, relanguage: { speaker, previous, ratio: 0 } };
    this.cancelRequested = false;
    this.lastAnnouncedTenth = 0;
    announce(t("people.relanguaging", { percent: formatPercent(0, i18n.locale) }));
    try {
      const { mode, glossary } = p.choices;
      const part = cleanTranscript(
        await invoke<Transcript>("transcribe_regions", {
          wavPath: p.audio.wavPath,
          regions: changed.map((r) => ({ ...r, prompt: buildPrompt(mode, glossary, r.language) })),
          model: p.transcript.model,
        }),
        { replacements: p.choices.replacements ?? [], locale: i18n.locale },
      );
      if (this.phase.name !== "transcribed") return;
      const segments = replaceSegments(this.phase.transcript.segments, changed, part.segments);
      const transcript = { ...this.phase.transcript, segments, language: mainLanguage(regions) };
      const merged = await invoke<Merged>("merge_transcript", { transcript, diarization: p.mixed.diarization });
      if (this.phase.name !== "transcribed") return;
      this.phase = { ...this.phase, transcript, merged };
      this.finishRelanguage({ ...p.mixed, speakerLanguages, regions }, null);
      announce(t("people.relanguageDone"));
    } catch (error) {
      if (this.phase.name !== "transcribed") return;
      this.updatePerson(speaker, { language: previous });
      const cancelled = toTranscribeError(error).code === "cancelled";
      this.finishRelanguage(p.mixed, cancelled ? "people.relanguageCancelled" : "people.relanguageFailed");
    }
  }

  private finishRelanguage(mixed: MixedResult, message: string | null): void {
    if (this.phase.name !== "transcribed") return;
    this.phase = { ...this.phase, mixed, relanguage: null, dirty: true };
    this.scheduleInterim();
    if (message) announce(t(message));
  }

  async cancelRelanguage(): Promise<void> {
    await invoke("cancel_transcription");
  }

  setInterview(change: Partial<Interview>): void {
    if (this.phase.name !== "transcribed") return;
    this.phase = { ...this.phase, interview: { ...this.phase.interview, ...change }, dirty: true };
    this.scheduleInterim();
  }

  private updatePerson(speaker: number, change: Partial<Person>): void {
    if (this.phase.name !== "transcribed") return;
    const people = this.phase.people.map((p) => (p.speaker === speaker ? { ...p, ...change } : p));
    this.phase = { ...this.phase, people, dirty: true };
    this.scheduleInterim();
  }

  private scheduleInterim(): void {
    clearTimeout(this.interimTimer);
    this.interimTimer = setTimeout(() => void this.saveInterim(), 500);
  }

  /**
   * Saves the transcript as Markdown. The first time asks where; later saves
   * go to the same file, after checking it was not changed elsewhere.
   */
  async save(): Promise<string | null> {
    const p = this.phase;
    if (p.name !== "transcribed" || p.saving) return null;
    let path = p.savedPath;
    if (path === null) {
      const chosen = await saveDialog({
        defaultPath: p.link ? `${safeFileName(p.link.title ?? "") || "Transcript"}.md` : defaultTranscriptPath(p.path),
        filters: [{ name: t("export.filterName"), extensions: ["md"] }],
      });
      if (!chosen) return null;
      path = chosen.toLowerCase().endsWith(".md") ? chosen : `${chosen}.md`;
    }

    this.phase = { ...p, saving: true, saveError: null };
    announce(t("export.saving"));
    const content = renderMarkdown({
      transcript: p.transcript,
      merged: p.merged,
      people: p.people,
      interview: p.interview,
      options: p.choices,
      profile: p.profile ?? undefined,
      profileId: p.profileId ?? undefined,
      sourcePath: p.path,
      link: p.link,
      appVersion: await getVersion(),
      created: isoWithOffset(new Date()),
      locale: i18n.locale,
    });

    let hash: string | null = null;
    let error: string | null = null;
    try {
      hash = await this.write(path, content, p.savedPath === null ? null : p.savedHash);
    } catch (e) {
      error = t("export.failed", { detail: describe(e) });
    }

    if (this.phase.name !== "transcribed") return null;
    if (hash === null) {
      this.phase = { ...this.phase, saving: false, saveError: error };
      if (error) announce(error);
      return null;
    }
    const interimId = this.phase.interimId;
    if (interimId) void invoke("discard_interim", { id: interimId }).catch(() => {});
    // Edits made while writing stay marked as unsaved.
    const changedMeanwhile = this.phase.people !== p.people || this.phase.interview !== p.interview;
    this.phase = {
      ...this.phase,
      saving: false,
      saveError: null,
      savedPath: path,
      savedHash: hash,
      dirty: changedMeanwhile,
      interimId: null,
    };
    announce(t("export.saved", { path: shortPath(path) }));
    await this.keepAudioNextTo(path);
    await this.writeExtraFormats(path, content, p);
    return path;
  }

  setKeepAudio(keep: boolean): void {
    this.keepLinkAudio = keep;
    if (this.phase.name === "transcribed") this.phase = { ...this.phase, keepAudio: keep };
  }

  /** Copies the downloaded audio next to the transcript, once (#19). */
  private async keepAudioNextTo(mdPath: string): Promise<void> {
    const p = this.phase;
    if (p.name !== "transcribed" || !p.link || !p.keepAudio || p.keptAudio) return;
    try {
      const kept = await invoke<string>("keep_link_audio", { downloaded: p.link.path, mdPath });
      if (this.phase.name === "transcribed") this.phase = { ...this.phase, keptAudio: kept };
      announce(t("link.kept", { name: fileName(kept) }));
    } catch (e) {
      announce(t("link.keepFailed", { detail: describe(e) }));
    }
  }

  /** SRT, WebVTT, TXT from the profile (#15), with the exact turn ends. */
  private async writeExtraFormats(path: string, content: string, p: { choices: TranscriptionOptions; transcript: Transcript; merged: Merged }) {
    if (p.choices.extraFormats.length === 0) return;
    try {
      const front = FrontMatter.parse(content);
      const written = await writeExports(
        {
          mdPath: path,
          body: front.body,
          title: front.meta().title,
          duration: p.transcript.durationSeconds,
          ends: p.merged.turns.map((turn) => turn.end),
        },
        p.choices.extraFormats,
        "ask",
      );
      if (written.length > 0) announce(t("exportFormats.done", { names: exportedNames(written) }));
    } catch (e) {
      announce(t("exportFormats.failed", { detail: describe(e) }));
    }
  }

  /** Returns the new hash, or null if the user keeps a file changed elsewhere. */
  private async write(path: string, content: string, expectedHash: string | null): Promise<string | null> {
    try {
      return await invoke<string>("write_transcript", { path, content, expectedHash });
    } catch (e) {
      if ((e as { code?: string })?.code !== "changedOnDisk") throw e;
      const overwrite = await ask(t("export.changed.message", { name: fileName(path) }), {
        title: t("export.changed.title"),
        kind: "warning",
        okLabel: t("export.changed.confirm"),
        cancelLabel: t("export.changed.cancel"),
      });
      if (!overwrite) return null;
      return invoke<string>("write_transcript", { path, content, expectedHash: null });
    }
  }

  /** Keeps the result in the app cache until the first save. */
  private async saveInterim(): Promise<void> {
    const p = this.phase;
    if (p.name !== "transcribed" || !p.interimId) return;
    const json = JSON.stringify({
      sourcePath: p.path,
      link: p.link,
      transcript: p.transcript,
      merged: p.merged,
      mixed: p.mixed,
      people: p.people,
      interview: p.interview,
      choices: p.choices,
      profile: p.profile,
      profileId: p.profileId,
    });
    await invoke("save_interim", { id: p.interimId, json }).catch(() => {});
  }

  /** Adds a language the recording seems to be in and uses it. */
  async addAndUseLanguage(code: string): Promise<void> {
    if (!settings.inputLanguages.includes(code)) {
      await setSetting("inputLanguages", [...settings.inputLanguages, code]);
    }
    this.chooseLanguage(code);
  }

  private startDetection(audio: PreparedAudio): void {
    const run = ++this.detectionRun;
    this.language = this.profile?.options.language ?? AUTO;
    this.languageTouched = false;
    this.detection = { state: "detecting" };
    announce(t("transcribe.language.detecting"));
    this.detecting = invoke<Detection>("detect_language", {
      wavPath: audio.wavPath,
      model: this.model,
      allowed: [...settings.inputLanguages],
    })
      .then((detection) => {
        if (run !== this.detectionRun) return null;
        this.detection = { state: "detected", detection };
        if (this.language === AUTO && detection.language) this.language = detection.language;
        return detection;
      })
      .catch(() => {
        if (run === this.detectionRun) this.detection = { state: "failed" };
        return null;
      });
  }

  private resetDetection(): void {
    this.detectionRun++;
    this.detection = { state: "idle" };
    this.language = this.profile?.options.language ?? AUTO;
    this.languageTouched = false;
    this.detecting = Promise.resolve(null);
  }

  async cancelTranscription(): Promise<void> {
    this.cancelRequested = true;
    await Promise.all([invoke("cancel_transcription"), invoke("cancel_diarization")]);
  }

  private prepared(): Prepared | null {
    const p = this.phase;
    if (p.name !== "ready" && p.name !== "transcribing" && p.name !== "transcribed") return null;
    return { path: p.path, probe: p.probe, source: p.source, audio: p.audio, link: p.link };
  }

  /** The converted WAV is only needed for this recording; drop it with it. */
  private discardAudio(): void {
    this.resetDetection();
    clearTimeout(this.interimTimer);
    if (this.phase.name === "transcribed" && this.phase.relanguage) void invoke("cancel_transcription");
    if (this.phase.name === "transcribed" && this.phase.interimId) {
      void invoke("discard_interim", { id: this.phase.interimId }).catch(() => {});
    }
    const prepared = this.prepared();
    if (prepared) void invoke("discard_audio", { path: prepared.audio.wavPath }).catch(() => {});
    if (this.link) void invoke("discard_link", { path: this.link.path }).catch(() => {});
    this.link = null;
  }

  private async convert(path: string, probe: ProbeResult, track: number): Promise<void> {
    const source: Source = { location: { kind: "file", value: path }, track, speaker: null };
    this.phase = { name: "converting", path, probe, track, ratio: null };
    this.lastAnnouncedTenth = -1;
    announce(t("import.converting"));
    try {
      const audio = await invoke<PreparedAudio>("prepare_audio", { source });
      this.phase = { name: "ready", path, probe, source, audio, link: this.link, error: null };
      this.startDetection(audio);
      announce(t("import.ready.title"));
    } catch (error) {
      const importError = toImportError(error);
      if (importError.code === "cancelled") {
        this.phase = { name: "idle" };
        announce(t("import.cancelled"));
        return;
      }
      throw error;
    }
  }

  private onProgress(progress: ProgressEvent): void {
    if (this.phase.name !== "converting") return;
    this.phase = { ...this.phase, ratio: progress.ratio };
    // Announce in 10 % steps only, so screen readers are not flooded.
    if (progress.ratio !== null) {
      const tenth = Math.floor(progress.ratio * 10);
      if (tenth > this.lastAnnouncedTenth) {
        this.lastAnnouncedTenth = tenth;
        announce(t("import.convertingPercent", { percent: formatPercent(progress.ratio, i18n.locale) }));
      }
    }
  }

  private onTranscribeProgress(progress: TranscribeProgress): void {
    if (this.phase.name === "transcribed" && this.phase.relanguage) {
      this.phase = { ...this.phase, relanguage: { ...this.phase.relanguage, ratio: progress.ratio } };
      const tenth = Math.floor(progress.ratio * 10);
      if (tenth > this.lastAnnouncedTenth) {
        this.lastAnnouncedTenth = tenth;
        announce(t("people.relanguaging", { percent: formatPercent(progress.ratio, i18n.locale) }));
      }
      return;
    }
    if (this.phase.name !== "transcribing") return;
    this.phase = { ...this.phase, ratio: progress.ratio };
    const tenth = Math.floor(progress.ratio * 10);
    if (tenth > this.lastAnnouncedTenth) {
      this.lastAnnouncedTenth = tenth;
      announce(t("transcribe.running", { percent: formatPercent(progress.ratio, i18n.locale) }));
    }
  }

  private onSpeakersProgress(ratio: number): void {
    if (this.phase.name !== "transcribing" || this.phase.speakersRatio === null) return;
    this.phase = { ...this.phase, speakersRatio: Math.max(this.phase.speakersRatio, ratio) };
  }

  private onLanguagesProgress(ratio: number): void {
    if (this.phase.name !== "transcribing" || this.phase.languagesRatio === null) return;
    this.phase = { ...this.phase, languagesRatio: Math.max(this.phase.languagesRatio, ratio) };
  }

  private fail(path: string | null, error: ImportError): void {
    this.phase = { name: "error", path, error };
    announce(errorMessage(error, this.extensions, i18n.locale));
  }
}

/** `<recording>.md` next to the recording. */
export function defaultTranscriptPath(recording: string): string {
  const cut = Math.max(recording.lastIndexOf("/"), recording.lastIndexOf("\\"));
  return `${recording.slice(0, cut + 1)}${fileStem(recording)}.md`;
}

/** A video title as a file name: no path separators or reserved characters. */
export function safeFileName(title: string): string {
  return title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** What to call the recording: the video title for a link, else the file name. */
export function recordingName(p: { path: string; link?: Fetched | null }): string {
  return p.link?.title?.trim() || fileName(p.path);
}

/** Folder and file name, e.g. "Interviews/P07.md". */
export function shortPath(path: string): string {
  return path.split(/[\\/]/).slice(-2).join("/");
}

function describe(error: unknown): string {
  if (typeof error === "string") return error;
  const detail = (error as { detail?: unknown })?.detail;
  return typeof detail === "string" ? detail : String((error as { code?: string })?.code ?? error);
}

export const importer = new Importer();
