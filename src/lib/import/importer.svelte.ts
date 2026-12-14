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
import type { Options, Transcript, TranscribeProgress } from "../transcribe/types";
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
  | ({ name: "transcribing"; options: Options; ratio: number; startedAt: number } & Prepared)
  | ({ name: "transcribed"; transcript: Transcript; elapsedSeconds: number } & Prepared)
  | { name: "error"; path: string | null; error: ImportError };

class Importer {
  phase = $state<ImportPhase>({ name: "idle" });
  extensions = $state<string[]>([]);
  private lastAnnouncedTenth = -1;

  async init(): Promise<() => void> {
    this.extensions = await invoke<string[]>("supported_extensions");
    const stops = await Promise.all([
      listen<ProgressEvent>("import://progress", (event) => this.onProgress(event.payload)),
      listen<TranscribeProgress>("transcribe://progress", (event) => this.onTranscribeProgress(event.payload)),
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

  async transcribe(options: Options): Promise<void> {
    if (this.phase.name !== "ready") return;
    const prepared = this.prepared();
    if (!prepared) return;
    const startedAt = Date.now();
    this.phase = { name: "transcribing", ...prepared, options, ratio: 0, startedAt };
    this.lastAnnouncedTenth = 0;
    announce(t("transcribe.preparing"));
    try {
      const transcript = await invoke<Transcript>("transcribe", { wavPath: prepared.audio.wavPath, options });
      this.phase = { name: "transcribed", ...prepared, transcript, elapsedSeconds: (Date.now() - startedAt) / 1000 };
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

  async cancelTranscription(): Promise<void> {
    await invoke("cancel_transcription");
  }

  private prepared(): Prepared | null {
    const p = this.phase;
    if (p.name !== "ready" && p.name !== "transcribing" && p.name !== "transcribed") return null;
    return { path: p.path, probe: p.probe, source: p.source, audio: p.audio };
  }

  /** The converted WAV is only needed for this recording; drop it with it. */
  private discardAudio(): void {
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

  private fail(path: string | null, error: ImportError): void {
    this.phase = { name: "error", path, error };
    announce(errorMessage(error, this.extensions, i18n.locale));
  }
}

export const importer = new Importer();
