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
}

const allowed: { [K in keyof Settings]: readonly Settings[K][] } = {
  appearance: ["system", "light", "dark"],
  uiLanguage: ["system", "de", "en"],
  whisperModel: ["large-v3-turbo", "small"],
};

export const DEFAULT_SETTINGS: Settings = {
  appearance: "system",
  uiLanguage: "system",
  whisperModel: "large-v3-turbo",
};

export const settings = $state<Settings>({ ...DEFAULT_SETTINGS });

const store = isTauri() ? new LazyStore("settings.json") : null;

function isValid<K extends keyof Settings>(key: K, value: unknown): value is Settings[K] {
  return (allowed[key] as readonly unknown[]).includes(value);
}

/**
 * Values theme-init.js needs before the first paint are mirrored into
 * localStorage, because the store can only be read asynchronously.
 */
function mirror<K extends keyof Settings>(key: K, value: Settings[K]) {
  try {
    localStorage.setItem(key, value);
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
  for (const key of Object.keys(allowed) as (keyof Settings)[]) {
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
