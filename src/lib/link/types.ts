// Mirrors src-tauri/src/ytdlp.rs (serde camelCase).

export interface ToolStatus {
  installed: boolean;
  version: string | null;
}

export interface InstallProgress {
  receivedBytes: number;
  totalBytes: number | null;
}

export interface LinkProgress {
  ratio: number | null;
}

/** The audio of a link in the cache, and what is said about it. */
export interface Fetched {
  path: string;
  url: string;
  title: string | null;
  channel: string | null;
  /** "2025-09-25" */
  uploadDate: string | null;
}

export type LinkErrorCode =
  | "toolMissing"
  | "invalidUrl"
  | "unsupported"
  | "drm"
  | "loginRequired"
  | "network"
  | "alreadyRunning"
  | "cancelled"
  | "checksumMismatch"
  | "failed";

export interface LinkError {
  code: LinkErrorCode;
  detail?: unknown;
}

const CODES: readonly LinkErrorCode[] = [
  "toolMissing",
  "invalidUrl",
  "unsupported",
  "drm",
  "loginRequired",
  "network",
  "alreadyRunning",
  "cancelled",
  "checksumMismatch",
  "failed",
];

export function toLinkError(error: unknown): LinkError {
  const code = (error as { code?: unknown })?.code;
  if (CODES.includes(code as LinkErrorCode)) return error as LinkError;
  return { code: "failed", detail: String(error) };
}

/** Only http and https, as the Rust side checks too. */
export function looksLikeLink(text: string): boolean {
  const url = text.trim();
  return /^https?:\/\/\S+$/i.test(url) && url.length <= 2048;
}

/** Approximate size of yt-dlp for macOS, for the sentence before loading. */
export const TOOL_SIZE_BYTES = 36_000_000;
