// Turns import data into sentences for the UI (pure, unit-tested).

import { t, type Locale } from "../i18n/index.svelte";
import type { AudioTrack, ImportError, ImportErrorCode } from "./types";

const KNOWN_CODES: readonly ImportErrorCode[] = [
  "notFound",
  "unsupportedType",
  "unreadable",
  "noAudio",
  "noSuchTrack",
  "conversionFailed",
  "cancelled",
  "internal",
  "multipleFiles",
];

/** Normalises whatever `invoke` rejected with into an ImportError. */
export function toImportError(error: unknown): ImportError {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (KNOWN_CODES.includes(code as ImportErrorCode)) return error as ImportError;
  }
  return { code: "internal", detail: String(error) };
}

export function formatList(extensions: readonly string[], locale: Locale): string {
  return new Intl.ListFormat(locale, { style: "short", type: "unit" }).format(extensions.map((e) => e));
}

export function errorMessage(error: ImportError, extensions: readonly string[], locale: Locale): string {
  return t(`import.error.${error.code}`, { formats: formatList(extensions, locale) }, locale);
}

/** "deu" / "de" → "Deutsch" in the UI locale; unknown codes stay as they are. */
export function languageName(code: string, locale: Locale): string {
  const aliases: Record<string, string> = { deu: "de", ger: "de", eng: "en", fra: "fr", fre: "fr", spa: "es", ita: "it" };
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(aliases[code] ?? code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

function channelText(channels: number | null, locale: Locale): string | null {
  if (!channels) return null;
  if (channels === 1) return t("import.track.mono", undefined, locale);
  if (channels === 2) return t("import.track.stereo", undefined, locale);
  return t("import.track.channels", { count: channels }, locale);
}

/** "Spur 2 · Raum · Deutsch · AAC · Stereo" */
export function trackLabel(track: AudioTrack, locale: Locale): string {
  const parts = [
    t("import.track.name", { number: track.index + 1 }, locale),
    track.title,
    track.language ? languageName(track.language, locale) : null,
    track.codec ? track.codec.toUpperCase() : null,
    channelText(track.channels, locale),
  ];
  return parts.filter(Boolean).join(" · ");
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function extensionOf(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}
