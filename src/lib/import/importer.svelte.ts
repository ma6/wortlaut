// State machine for opening a recording:
// idle → probing → (chooseTrack) → converting → ready, or error at any step.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { formatPercent } from "../format";
import { errorMessage, extensionOf, toImportError } from "./text";
import type { ImportError, PreparedAudio, ProbeResult, ProgressEvent, Source } from "./types";

export type ImportPhase =
  | { name: "idle" }
  | { name: "probing"; path: string }
  | { name: "chooseTrack"; path: string; probe: ProbeResult }
  | { name: "converting"; path: string; probe: ProbeResult; track: number; ratio: number | null }
  | { name: "ready"; path: string; probe: ProbeResult; source: Source; audio: PreparedAudio }
  | { name: "error"; path: string | null; error: ImportError };

class Importer {
  phase = $state<ImportPhase>({ name: "idle" });
  extensions = $state<string[]>([]);
  private lastAnnouncedTenth = -1;

  async init(): Promise<() => void> {
    this.extensions = await invoke<string[]>("supported_extensions");
    const unlisten = await listen<ProgressEvent>("import://progress", (event) => this.onProgress(event.payload));
    return unlisten;
  }

  /** Entry point for the file dialog and drag & drop. */
  async open(paths: string[]): Promise<void> {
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
    this.phase = { name: "idle" };
  }

  private async convert(path: string, probe: ProbeResult, track: number): Promise<void> {
    const source: Source = { location: { kind: "file", value: path }, track, speaker: null };
    this.phase = { name: "converting", path, probe, track, ratio: null };
    this.lastAnnouncedTenth = -1;
    announce(t("import.converting"));
    try {
      const audio = await invoke<PreparedAudio>("prepare_audio", { source });
      this.phase = { name: "ready", path, probe, source, audio };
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

  private fail(path: string | null, error: ImportError): void {
    this.phase = { name: "error", path, error };
    announce(errorMessage(error, this.extensions, i18n.locale));
  }
}

export const importer = new Importer();
