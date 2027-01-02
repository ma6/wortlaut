// App-wide settings, persisted with tauri-plugin-store and shared between all
// windows. Changes in one window reach the others through onKeyChange.

import { isTauri } from "@tauri-apps/api/core";
import { LazyStore } from "@tauri-apps/plugin-store";
import { isZoom } from "./zoom";
import type { Uncertain } from "./export/remote/notion";
import { isConnections, isTargets, type Connection, type Target } from "./export/remote/targets";

export type WhisperModel = "large-v3-turbo" | "small";

/** Font of the transcript text (#40); stacks in tokens.css and platform/<os>.css. */
export type TranscriptFont = "system" | "serif" | "rounded" | "mono";
export const TRANSCRIPT_FONTS: readonly TranscriptFont[] = ["system", "serif", "rounded", "mono"];

/** How the editor shows the transcript text (#42). */
export type EditorView = "formatted" | "source";
export const EDITOR_VIEWS: readonly EditorView[] = ["formatted", "source"];

/** Light or dark (#43); "system" follows the operating system. */
export type ColourScheme = "system" | "light" | "dark";
export const COLOUR_SCHEMES: readonly ColourScheme[] = ["system", "light", "dark"];

/** Language of the interface (#43); "system" follows the operating system. */
export type UiLanguage = "system" | "de" | "en";
export const UI_LANGUAGES: readonly UiLanguage[] = ["system", "de", "en"];

/** Playback speeds (#97); the pitch stays the same. */
export const PLAYBACK_RATES: readonly number[] = [0.75, 1, 1.25, 1.5, 1.75, 2];

export interface Settings {
  /** Model chosen in the setup; the starting value of the profile "Standard" (#13). */
  whisperModel: WhisperModel;
  /** Id of the profile preselected for new recordings (#13). */
  defaultProfile: string;
  /** Languages spoken in the recordings (whisper codes), at least one. */
  inputLanguages: string[];
  /** The first-launch setup was finished or not needed (#33). */
  setupDone: boolean;
  /** Transcripts last opened or saved, newest first (#24). */
  recentTranscripts: string[];
  /** Zoom of the transcript view, 0.8 to 2 (#39). */
  transcriptZoom: number;
  transcriptFont: TranscriptFont;
  /** The details sidebar next to the transcript text is shown (#41). */
  detailsOpen: boolean;
  editorView: EditorView;
  colourScheme: ColourScheme;
  uiLanguage: UiLanguage;
  /** Recordings chosen by hand for playback (#25): .md path → recording. */
  recordings: Record<string, string>;
  /** Ask GitHub for a new version at launch (#56). */
  checkForUpdates: boolean;
  /** Download a new version by itself and install it on quit; needs checkForUpdates. */
  installUpdates: boolean;
  /** Reviewing uncertain words plays each one as it is shown (#58). */
  reviewAutoPlay: boolean;
  /** Speed of playback (#97), one of PLAYBACK_RATES. */
  playbackRate: number;
  /** Notion instances with a token in the keychain (#75): "Kunde 1", "Kunde 2" … */
  connections: Connection[];
  /** Databases within the connections that transcripts go to. */
  targets: Target[];
  /** Id of the target last sent to, preselected next time. */
  lastTarget: string;
  /** Uncertain words when sending to Notion or Confluence: highlighted or plain (#75). */
  remoteUncertain: Uncertain;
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
  defaultProfile: (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{1,64}$/.test(value),
  setupDone: (value: unknown): value is boolean => typeof value === "boolean",
  recentTranscripts: (value: unknown): value is string[] =>
    Array.isArray(value) && value.length <= 50 && value.every((v) => typeof v === "string" && v.length > 0),
  transcriptZoom: isZoom,
  transcriptFont: oneOf<TranscriptFont>(TRANSCRIPT_FONTS),
  detailsOpen: (value: unknown): value is boolean => typeof value === "boolean",
  editorView: oneOf<EditorView>(EDITOR_VIEWS),
  colourScheme: oneOf<ColourScheme>(COLOUR_SCHEMES),
  uiLanguage: oneOf<UiLanguage>(UI_LANGUAGES),
  recordings: (value: unknown): value is Record<string, string> =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length <= 500 &&
    Object.values(value).every((v) => typeof v === "string" && v.length > 0),
  checkForUpdates: (value: unknown): value is boolean => typeof value === "boolean",
  installUpdates: (value: unknown): value is boolean => typeof value === "boolean",
  reviewAutoPlay: (value: unknown): value is boolean => typeof value === "boolean",
  playbackRate: oneOf<number>(PLAYBACK_RATES),
  connections: isConnections,
  targets: isTargets,
  lastTarget: (value: unknown): value is string => typeof value === "string" && value.length <= 40,
  remoteUncertain: oneOf<Uncertain>(["highlight", "plain"]),
};

/** Former settings: "appearance" became "colourScheme" (#30, #43). */
const REMOVED = ["appearance"] as const;

/** Values theme-init.js reads before the first paint. */
const MIRRORED: readonly (keyof Settings)[] = ["colourScheme", "uiLanguage"];

/**
 * Mirrored into localStorage, because the store can only be read
 * asynchronously and theme-init.js must run before the first paint.
 */
function mirror<K extends keyof Settings>(key: K, value: Settings[K]) {
  if (!MIRRORED.includes(key)) return;
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Private mode or storage disabled: only the first paint is affected.
  }
}

export const DEFAULT_SETTINGS: Settings = {
  whisperModel: "large-v3-turbo",
  inputLanguages: ["de", "en"],
  defaultProfile: "standard",
  setupDone: false,
  recentTranscripts: [],
  transcriptZoom: 1,
  transcriptFont: "system",
  detailsOpen: true,
  editorView: "formatted",
  colourScheme: "system",
  uiLanguage: "system",
  recordings: {},
  checkForUpdates: true,
  installUpdates: true,
  reviewAutoPlay: false,
  playbackRate: 1,
  connections: [],
  targets: [],
  lastTarget: "",
  remoteUncertain: "highlight",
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
    mirror(key, value);
  }
}

let loading: Promise<void> | null = null;

/** Reads the stored settings once; later calls wait for the same read. */
export function loadSettings(): Promise<void> {
  loading ??= read();
  return loading;
}

async function read(): Promise<void> {
  if (!store) return;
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
