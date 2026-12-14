// App-wide settings, persisted with tauri-plugin-store and shared between all
// windows. Changes in one window reach the others through onKeyChange.

import { isTauri } from "@tauri-apps/api/core";
import { LazyStore } from "@tauri-apps/plugin-store";

export type Appearance = "system" | "light" | "dark";
export type UiLanguage = "system" | "de" | "en";
export type WhisperModel = "large-v3-turbo" | "small";

export interface Settings {
  appearance: Appearance;
  uiLanguage: UiLanguage;
  /** Default model until profiles (#13) take over. */
  whisperModel: WhisperModel;
  /** Languages spoken in the recordings (whisper codes), at least one. */
  inputLanguages: string[];
}

const oneOf =
  <T>(values: readonly T[]) =>
  (value: unknown): value is T =>
    (values as readonly unknown[]).includes(value);

/** Whisper codes are two or three lowercase letters ("de", "haw", "yue"). */
export function isLanguageList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => typeof v === "string" && /^[a-z]{2,3}$/.test(v)) &&
    new Set(value).size === value.length
  );
}

const validators: { [K in keyof Settings]: (value: unknown) => value is Settings[K] } = {
  appearance: oneOf<Appearance>(["system", "light", "dark"]),
  uiLanguage: oneOf<UiLanguage>(["system", "de", "en"]),
  whisperModel: oneOf<WhisperModel>(["large-v3-turbo", "small"]),
  inputLanguages: isLanguageList,
};

/** Values theme-init.js reads before the first paint. */
const MIRRORED: readonly (keyof Settings)[] = ["appearance", "uiLanguage"];

export const DEFAULT_SETTINGS: Settings = {
  appearance: "system",
  uiLanguage: "system",
  whisperModel: "large-v3-turbo",
  inputLanguages: ["de", "en"],
};

export const settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));

const store = isTauri() ? new LazyStore("settings.json") : null;

function isValid<K extends keyof Settings>(key: K, value: unknown): value is Settings[K] {
  return validators[key](value);
}

/**
 * Values theme-init.js needs before the first paint are mirrored into
 * localStorage, because the store can only be read asynchronously.
 */
function mirror<K extends keyof Settings>(key: K, value: Settings[K]) {
  if (!MIRRORED.includes(key)) return;
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Private mode or storage disabled: only the first paint is affected.
  }
}

function apply<K extends keyof Settings>(key: K, value: unknown) {
  if (isValid(key, value)) {
    settings[key] = value;
    mirror(key, value);
  }
}

let loaded = false;

export async function loadSettings(): Promise<void> {
  if (!store || loaded) return;
  loaded = true;
  for (const key of Object.keys(validators) as (keyof Settings)[]) {
    apply(key, await store.get(key));
    await store.onKeyChange(key, (value) => apply(key, value));
  }
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  apply(key, value);
  if (store) {
    await store.set(key, value);
    await store.save();
  }
}
