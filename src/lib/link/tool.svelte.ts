// yt-dlp for links (#19): status, download and update, shared by the main
// window and the settings. Nothing is downloaded without a click.

import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { t } from "../i18n/index.svelte";
import { type InstallProgress, type ToolStatus, toLinkError } from "./types";

class Tool {
  status = $state<ToolStatus | null>(null);
  installing = $state(false);
  progress = $state<InstallProgress | null>(null);
  error = $state<string | null>(null);
  private started: Promise<() => void> | null = null;

  /** Reads the status and follows changes from other windows. */
  init(): Promise<() => void> {
    if (!isTauri()) return Promise.resolve(() => {});
    this.started ??= listen<InstallProgress>("ytdlp://progress", (event) => {
      if (event.payload.totalBytes === null && event.payload.receivedBytes === 0) {
        this.progress = null;
        void this.refresh();
      } else {
        this.progress = event.payload;
      }
    }).then((stop) => {
      void this.refresh();
      return stop;
    });
    return this.started;
  }

  async refresh(): Promise<void> {
    this.status = await invoke<ToolStatus>("ytdlp_status").catch(() => null);
  }

  get installed(): boolean {
    return this.status?.installed ?? false;
  }

  /** Downloads or updates; the result is checked against the release's checksums. */
  async install(): Promise<boolean> {
    if (this.installing) return false;
    this.installing = true;
    this.error = null;
    try {
      this.status = await invoke<ToolStatus>("ytdlp_install");
      return true;
    } catch (e) {
      const error = toLinkError(e);
      this.error = t(`link.tool.error.${error.code === "checksumMismatch" || error.code === "network" ? error.code : "failed"}`);
      return false;
    } finally {
      this.installing = false;
      this.progress = null;
    }
  }

  async remove(): Promise<void> {
    await invoke("ytdlp_remove").catch(() => {});
    await this.refresh();
  }
}

export const tool = new Tool();
