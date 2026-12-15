// Locale-aware formatting for everything the UI shows. Never format numbers,
// dates or sizes by hand (Dessau writing rule): separators and order differ.

import type { Locale } from "./i18n/index.svelte";

/** Narrow no-break space between a number and its unit. Deliberate, keep it. */
export const NNBSP = " ";

const intlTag: Record<Locale, string> = { de: "de-DE", en: "en-GB" };

export function formatNumber(value: number, locale: Locale, maxFractionDigits = 1): string {
  return new Intl.NumberFormat(intlTag[locale], { maximumFractionDigits: maxFractionDigits }).format(value);
}

/** Takes a ratio (0.42), not a percentage. */
export function formatPercent(ratio: number, locale: Locale): string {
  const n = new Intl.NumberFormat(intlTag[locale], { maximumFractionDigits: 0 }).format(ratio * 100);
  return `${n}${NNBSP}%`;
}

const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Decimal units (1 KB = 1000 B), as Finder shows them. */
export function formatFileSize(bytes: number, locale: Locale): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${formatNumber(value, locale, unit === 0 ? 0 : 1)}${NNBSP}${SIZE_UNITS[unit]}`;
}

/** Timestamp as hh:mm:ss, the same in every locale (used in transcripts). */
export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Seconds of a timestamp "hh:mm:ss" (or "mm:ss"); null if it is none. */
export function parseTimestamp(value: string): number | null {
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(value)) return null;
  return value.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}

/** Date in the UI locale, e.g. "14.12.2026" or "14/12/2026". */
export function formatDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlTag[locale], { dateStyle: "medium" }).format(date);
}

/** Time in 24-hour format in both languages. */
export function formatTime(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlTag[locale], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** Local time as ISO 8601 with offset, e.g. "2026-12-14T17:30:00+01:00" (front matter). */
export function isoWithOffset(date: Date): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(offset / 60)}:${pad(offset % 60)}`
  );
}
