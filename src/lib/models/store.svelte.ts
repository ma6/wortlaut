// Live model list for the UI. Every window keeps its own copy and refreshes it
// on progress events, so the main window knows when a download finished.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { announce } from "../announcer.svelte";
import { i18n, t } from "../i18n/index.svelte";
import { entryName, errorText, toEntries, toModelError, type ModelEntry, type ModelInfo } from "./models";

interface Progress {
  id: string;
  receivedBytes: number;
  totalBytes: number;
}

class ModelStore {
  models = $state<ModelInfo[]>([]);
  errors = $state<Record<string, string>>({});
  entries = $derived<ModelEntry[]>(toEntries(this.models));

  async init(): Promise<() => void> {
    await this.refresh();
    return listen<Progress>("models://progress", (event) => this.onProgress(event.payload));
  }

  async refresh(): Promise<void> {
    this.models = await invoke<ModelInfo[]>("list_models");
  }

  isInstalled(id: string): boolean {
    return this.models.some((m) => m.id === id && m.status.state === "installed");
  }

  /** Downloads all models of an entry one after another. */
  async download(entry: ModelEntry): Promise<void> {
    const name = entryName(entry.key, i18n.locale);
    this.errors = { ...this.errors, [entry.key]: "" };
    try {
      for (const id of entry.ids) {
        if (this.isInstalled(id)) continue;
        const pending = invoke("download_model", { id });
        await this.refresh();
        await pending;
      }
      announce(t("models.done", { name }));
    } catch (error) {
      const e = toModelError(error);
      if (e.code !== "cancelled") {
        const text = errorText(e, name, i18n.locale);
        this.errors = { ...this.errors, [entry.key]: text };
        announce(text);
      }
    } finally {
      await this.refresh();
    }
  }

  async cancel(entry: ModelEntry): Promise<void> {
    for (const id of entry.ids) await invoke("cancel_model_download", { id });
  }

  async remove(entry: ModelEntry): Promise<void> {
    for (const id of entry.ids) await invoke("delete_model", { id });
    await this.refresh();
  }

  private onProgress(p: Progress): void {
    const model = this.models.find((m) => m.id === p.id);
    if (!model) return;
    if (p.receivedBytes === 0) {
      // Final event of a download (finished, failed or cancelled).
      void this.refresh();
      return;
    }
    model.status = { state: "downloading", receivedBytes: p.receivedBytes };
  }
}

export const modelStore = new ModelStore();
