// App-wide settings, persisted with tauri-plugin-store and shared between all
// windows. Changes in one window reach the others through onKeyChange.

import { isTauri } from "@tauri-apps/api/core";
import { LazyStore } from "@tauri-apps/plugin-store";

export type WhisperModel = "large-v3-turbo" | "small";

export interface Settings {
  /** Default model until profiles (#13) take over. */
  whisperModel: WhisperModel;
  /** Languages spoken in the recordings (whisper codes), at least one. */
  inputLanguages: string[];
  /** The first-launch setup was finished or not needed (#33). */
  setupDone: boolean;
  /** Transcripts last opened or saved, newest first (#24). */
  recentTranscripts: string[];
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
  whisperModel: oneOf<WhisperModel>(["large-v3-turbo", "small"]),
  inputLanguages: isLanguageList,
  setupDone: (value: unknown): value is boolean => typeof value === "boolean",
  recentTranscripts: (value: unknown): value is string[] =>
    Array.isArray(value) && value.length <= 50 && value.every((v) => typeof v === "string" && v.length > 0),
};

/** Former settings; language and appearance now follow the system (#30). */
const REMOVED = ["appearance", "uiLanguage"] as const;

export const DEFAULT_SETTINGS: Settings = {
  whisperModel: "large-v3-turbo",
  inputLanguages: ["de", "en"],
  setupDone: false,
  recentTranscripts: [],
};

export const settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));

/** Whether the store was read, and which keys it held at that point. */
export const settingsMeta = $state({ loaded: !isTauri(), storedKeys: [] as (keyof Settings)[] });

const store = isTauri() ? new LazyStore("settings.json") : null;

function isValid<K extends keyof Settings>(key: K, value: unknown): value is Settings[K] {
  return validators[key](value);
}

function apply<K extends keyof Settings>(key: K, value: unknown) {
  if (isValid(key, value)) {
    settings[key] = value;
  }
}

let loaded = false;

export async function loadSettings(): Promise<void> {
  if (!store || loaded) return;
  loaded = true;
  await dropRemoved(store);
  const storedKeys: (keyof Settings)[] = [];
  for (const key of Object.keys(validators) as (keyof Settings)[]) {
    const value = await store.get(key);
    if (isValid(key, value)) storedKeys.push(key);
    apply(key, value);
    await store.onKeyChange(key, (v) => apply(key, v));
  }
  settingsMeta.storedKeys = storedKeys;
  settingsMeta.loaded = true;
}

async function dropRemoved(s: LazyStore): Promise<void> {
  let changed = false;
  for (const key of REMOVED) {
    if (await s.delete(key)) changed = true;
    try {
      localStorage.removeItem(key);
    } catch {
      // storage disabled: nothing to remove
    }
  }
  if (changed) await s.save();
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  apply(key, value);
  if (store) {
    await store.set(key, value);
    await store.save();
  }
}
