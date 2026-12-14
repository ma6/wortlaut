// State machine for one recording:
// idle → probing → (chooseTrack) → converting → ready → transcribing → transcribed,
// or error while opening. A failed or cancelled transcription returns to ready.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { formatPercent } from "../format";
import { errorMessage, extensionOf, toImportError } from "./text";
import { toTranscribeError, transcribeErrorMessage } from "../transcribe/text";
import type { Detection, Diarization, Merged, Options, Transcript, TranscribeProgress } from "../transcribe/types";
import { setSetting, settings } from "../settings.svelte";
import type { ImportError, PreparedAudio, ProbeResult, ProgressEvent, Source } from "./types";

interface Prepared {
  path: string;
  probe: ProbeResult;
  source: Source;
  audio: PreparedAudio;
}

export type ImportPhase =
  | { name: "idle" }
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
    } & Prepared)
  | ({
      name: "transcribed";
      transcript: Transcript;
      merged: Merged;
      /** Speaker separation was wanted but failed. */
      speakersFailed: boolean;
      elapsedSeconds: number;
    } & Prepared)
  | { name: "error"; path: string | null; error: ImportError };

/** Language detection for the prepared recording, see detect_language in Rust. */
export type DetectionState =
  | { state: "idle" }
  | { state: "detecting" }
  | { state: "detected"; detection: Detection }
  | { state: "failed" };

/** "auto" uses the detected language. */
export const AUTO = "auto";

class Importer {
  phase = $state<ImportPhase>({ name: "idle" });
  detection = $state<DetectionState>({ state: "idle" });
  /** The input language chosen for this recording, or AUTO. */
  language = $state<string>(AUTO);
  /** Number of people for speaker separation; null means unknown. */
  speakers = $state<number | null>(2);
  private detecting: Promise<Detection | null> = Promise.resolve(null);
  private detectionRun = 0;
  extensions = $state<string[]>([]);
  private lastAnnouncedTenth = -1;

  async init(): Promise<() => void> {
    this.extensions = await invoke<string[]>("supported_extensions");
    const stops = await Promise.all([
      listen<ProgressEvent>("import://progress", (event) => this.onProgress(event.payload)),
      listen<TranscribeProgress>("transcribe://progress", (event) => this.onTranscribeProgress(event.payload)),
      listen<TranscribeProgress>("diarize://progress", (event) => this.onSpeakersProgress(event.payload.ratio)),
    ]);
    return () => stops.forEach((stop) => stop());
  }

  /** Entry point for the file dialog and drag & drop. */
  async open(paths: string[]): Promise<void> {
    this.discardAudio();
    if (paths.length !== 1) {
      this.fail(null, { code: "multipleFiles" });
      return;
    }
    const path = paths[0];
    if (!this.extensions.includes(extensionOf(path))) {
      this.fail(path, { code: "unsupportedType" });
      return;
    }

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
    const options: Options = { model, language: null };
    this.phase = {
      name: "transcribing",
      ...prepared,
      options,
      ratio: 0,
      startedAt,
      speakersRatio: separate ? 0 : null,
    };
    this.lastAnnouncedTenth = 0;
    announce(t("transcribe.preparing"));

    const diarizing: Promise<Diarization | "failed" | "cancelled" | null> = separate
      ? invoke<Diarization>("diarize", { wavPath: prepared.audio.wavPath, speakers: this.speakers })
          .then((d) => {
            this.onSpeakersProgress(1);
            return d;
          })
          .catch((error: unknown) =>
            toTranscribeError(error).code === "cancelled" ? ("cancelled" as const) : ("failed" as const),
          )
      : Promise.resolve(null);

    try {
      // Detection and transcription share the model; let detection finish first.
      const detection = await this.detecting;
      options.language = this.language === AUTO ? (detection?.language ?? null) : this.language;
      const transcript = await invoke<Transcript>("transcribe", { wavPath: prepared.audio.wavPath, options });
      if (this.phase.name === "transcribing" && this.phase.speakersRatio !== null && this.phase.speakersRatio < 1) {
        announce(t("transcribe.speakers.waiting"));
      }
      const diarization = await diarizing;
      // Cancelled while waiting for the speakers: the transcript is dropped too.
      if (diarization === "cancelled") throw { code: "cancelled" };
      const merged = await invoke<Merged>("merge_transcript", {
        transcript,
        diarization: diarization === "failed" ? null : diarization,
      });
      this.phase = {
        name: "transcribed",
        ...prepared,
        transcript,
        merged,
        speakersFailed: diarization === "failed",
        elapsedSeconds: (Date.now() - startedAt) / 1000,
      };
      announce(t("transcribe.done.title"));
    } catch (error) {
      void invoke("cancel_diarization");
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

  /** Adds a language the recording seems to be in and uses it. */
  async addAndUseLanguage(code: string): Promise<void> {
    if (!settings.inputLanguages.includes(code)) {
      await setSetting("inputLanguages", [...settings.inputLanguages, code]);
    }
    this.language = code;
  }

  private startDetection(audio: PreparedAudio): void {
    const run = ++this.detectionRun;
    this.language = AUTO;
    this.detection = { state: "detecting" };
    announce(t("transcribe.language.detecting"));
    this.detecting = invoke<Detection>("detect_language", {
      wavPath: audio.wavPath,
      model: settings.whisperModel,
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
    this.language = AUTO;
    this.detecting = Promise.resolve(null);
  }

  async cancelTranscription(): Promise<void> {
    await Promise.all([invoke("cancel_transcription"), invoke("cancel_diarization")]);
  }

  private prepared(): Prepared | null {
    const p = this.phase;
    if (p.name !== "ready" && p.name !== "transcribing" && p.name !== "transcribed") return null;
    return { path: p.path, probe: p.probe, source: p.source, audio: p.audio };
  }

  /** The converted WAV is only needed for this recording; drop it with it. */
  private discardAudio(): void {
    this.resetDetection();
    const prepared = this.prepared();
    if (prepared) void invoke("discard_audio", { path: prepared.audio.wavPath }).catch(() => {});
  }

  private async convert(path: string, probe: ProbeResult, track: number): Promise<void> {
    const source: Source = { location: { kind: "file", value: path }, track, speaker: null };
    this.phase = { name: "converting", path, probe, track, ratio: null };
    this.lastAnnouncedTenth = -1;
    announce(t("import.converting"));
    try {
      const audio = await invoke<PreparedAudio>("prepare_audio", { source });
      this.phase = { name: "ready", path, probe, source, audio, error: null };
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

  private fail(path: string | null, error: ImportError): void {
    this.phase = { name: "error", path, error };
    announce(errorMessage(error, this.extensions, i18n.locale));
  }
}

export const importer = new Importer();
