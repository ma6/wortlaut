// Model types (mirroring src-tauri/src/models.rs) and pure helpers.

import { formatFileSize, formatPercent } from "../format";
import { t, type Locale } from "../i18n/index.svelte";

export type ModelKind = "whisper" | "diarization";

export type ModelStatus =
  | { state: "missing" }
  | { state: "partial"; receivedBytes: number }
  | { state: "downloading"; receivedBytes: number }
  | { state: "installed" };

export interface ModelInfo {
  id: string;
  kind: ModelKind;
  fileName: string;
  sizeBytes: number;
  license: string;
  status: ModelStatus;
}

export type ModelErrorCode =
  | "unknown"
  | "alreadyDownloading"
  | "network"
  | "diskFull"
  | "checksumMismatch"
  | "cancelled"
  | "io";

export interface ModelError {
  code: ModelErrorCode;
  detail?: unknown;
}

/** What the UI shows as one row: a whisper model, or all diarization models. */
export interface ModelEntry {
  key: string;
  ids: string[];
  sizeBytes: number;
  status: ModelStatus;
}

function received(status: ModelStatus, size: number): number {
  if (status.state === "installed") return size;
  if (status.state === "missing") return 0;
  return status.receivedBytes;
}

/** Combines models into rows; the diarization models form one row. */
export function toEntries(models: ModelInfo[]): ModelEntry[] {
  const entries: ModelEntry[] = models
    .filter((m) => m.kind === "whisper")
    .map((m) => ({ key: m.id, ids: [m.id], sizeBytes: m.sizeBytes, status: m.status }));

  const parts = models.filter((m) => m.kind === "diarization");
  if (parts.length > 0) {
    const sizeBytes = parts.reduce((sum, m) => sum + m.sizeBytes, 0);
    const got = parts.reduce((sum, m) => sum + received(m.status, m.sizeBytes), 0);
    let status: ModelStatus;
    if (parts.every((m) => m.status.state === "installed")) status = { state: "installed" };
    else if (parts.some((m) => m.status.state === "downloading")) status = { state: "downloading", receivedBytes: got };
    else if (got > 0) status = { state: "partial", receivedBytes: got };
    else status = { state: "missing" };
    entries.push({ key: "diarization", ids: parts.map((m) => m.id), sizeBytes, status });
  }
  return entries;
}

export function entryName(key: string, locale: Locale): string {
  return t(`models.name.${key}`, undefined, locale);
}

export function statusText(entry: ModelEntry, locale: Locale): string {
  const s = entry.status;
  const total = formatFileSize(entry.sizeBytes, locale);
  switch (s.state) {
    case "installed":
      return t("models.status.installed", undefined, locale);
    case "missing":
      return t("models.status.missing", undefined, locale);
    case "partial":
      return t("models.status.partial", { received: formatFileSize(s.receivedBytes, locale), total }, locale);
    case "downloading":
      return t(
        "models.status.downloading",
        {
          percent: formatPercent(s.receivedBytes / entry.sizeBytes, locale),
          received: formatFileSize(s.receivedBytes, locale),
          total,
        },
        locale,
      );
  }
}

export function toModelError(error: unknown): ModelError {
  if (typeof error === "object" && error !== null && "code" in error) return error as ModelError;
  return { code: "unknown", detail: String(error) };
}

export function errorText(error: ModelError, name: string, locale: Locale): string {
  if (error.code === "diskFull") {
    const d = error.detail as { needed: number; available: number };
    return t(
      "models.error.diskFull",
      { name, needed: formatFileSize(d.needed, locale), available: formatFileSize(d.available, locale) },
      locale,
    );
  }
  const known = ["network", "checksumMismatch", "io", "alreadyDownloading"];
  return t(`models.error.${known.includes(error.code) ? error.code : "unknown"}`, { name }, locale);
}
