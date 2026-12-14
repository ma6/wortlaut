// Input languages: names and sorting for the UI (pure, unit-tested).

import { invoke } from "@tauri-apps/api/core";
import type { Locale } from "./i18n/index.svelte";
import { languageName } from "./import/text";

export interface LanguageOption {
  code: string;
  name: string;
}

/** Codes with their names in the UI language, sorted by name. */
export function languageOptions(codes: readonly string[], locale: Locale): LanguageOption[] {
  const collator = new Intl.Collator(locale);
  return codes
    .map((code) => ({ code, name: languageName(code, locale) }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

/** Languages that can still be added. */
export function addableLanguages(all: readonly string[], chosen: readonly string[], locale: Locale): LanguageOption[] {
  return languageOptions(
    all.filter((code) => !chosen.includes(code)),
    locale,
  );
}

let whisperLanguages: Promise<string[]> | null = null;

/** All codes whisper knows; asked once from Rust. */
export function loadWhisperLanguages(): Promise<string[]> {
  whisperLanguages ??= invoke<string[]>("whisper_languages");
  return whisperLanguages;
}
