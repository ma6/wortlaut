// Playback of the recording behind a transcript (#25). The recording is the
// file named in `source` next to the .md, or one chosen once and remembered
// in the settings (not in the .md). WebKit plays common formats itself;
// others are played through the WAV the import makes anyway.

import { untrack } from "svelte";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { announce } from "../announcer.svelte";
import { formatNumber, formatTimestamp } from "../format";
import { i18n, t, type Locale } from "../i18n/index.svelte";
import { extensionOf } from "../import/text";
import { PLAYBACK_RATES, setSetting, settings } from "../settings.svelte";
import { NATIVE_EXTENSIONS } from "./time";

export type PlaybackAction = "toggle" | "back" | "forward" | "here" | "faster" | "slower" | "normal";

export const SKIP_SECONDS = 5;

/** What the open editor tells the player. */
export interface PlaybackContext {
  mdPath: string;
  /** File name from the front matter; null if it is missing. A pseudonymised version has no player at all. */
  source: string | null;
  /** The timestamp at the cursor, in seconds. */
  cursorTime: () => number | null;
  /** Extensions offered when the recording has to be chosen. */
  extensions: string[];
}

class Player {
  /** A recording is loaded: from the first play until stopped. */
  visible = $state(false);
  playing = $state(false);
  loading = $state(false);
  current = $state(0);
  duration = $state<number | null>(null);
  error = $state<string | null>(null);
  /** File name of what is playing, for the bar. */
  name = $state("");

  private audio: HTMLAudioElement | null = null;
  /** Where playing a range stops (#103); null plays on. */
  private stopAt: number | null = null;
  /** The open editor; the bar is there as long as one is. */
  private context = $state.raw<PlaybackContext | null>(null);
  /** The .md the loaded source belongs to. */
  private loadedFor: string | null = null;
  private recording: string | null = null;
  /** A WAV made for playback, removed when closing. */
  private wav: string | null = null;

  /** The <audio> element of the bar. */
  attach(audio: HTMLAudioElement): () => void {
    this.audio = audio;
    const sync = () => {
      if (this.stopAt !== null && audio.currentTime >= this.stopAt) {
        this.stopAt = null;
        audio.pause();
      }
      this.current = audio.currentTime;
      this.duration = Number.isFinite(audio.duration) ? audio.duration : null;
      this.playing = !audio.paused;
    };
    const onerror = () => void this.fallBackToWav();
    const events = ["timeupdate", "durationchange", "play", "pause", "ended", "loadedmetadata"];
    events.forEach((e) => audio.addEventListener(e, sync));
    audio.addEventListener("error", onerror);
    return () => {
      events.forEach((e) => audio.removeEventListener(e, sync));
      audio.removeEventListener("error", onerror);
      if (this.audio === audio) this.audio = null;
    };
  }

  /** The editor that is open now; null when none is. */
  setContext(context: PlaybackContext | null): void {
    // Called from an effect: reading the old context there would make the
    // effect depend on what it writes and run again and again.
    const old = untrack(() => this.context);
    if (context?.mdPath !== old?.mdPath) void this.close();
    this.context = context;
  }

  get available(): boolean {
    return this.context !== null;
  }

  /** The recording's file name before anything is loaded. */
  get sourceName(): string {
    return this.context?.source ?? "";
  }

  async action(action: PlaybackAction): Promise<void> {
    if (!this.context) return;
    if (action === "here") {
      await this.playFrom(this.context.cursorTime() ?? this.current);
    } else if (action === "toggle") {
      await this.toggle();
    } else if (action === "faster" || action === "slower") {
      this.stepRate(action === "faster" ? 1 : -1);
    } else if (action === "normal") {
      this.setRate(1);
    } else {
      this.skip(action === "back" ? -SKIP_SECONDS : SKIP_SECONDS);
    }
  }

  async playFrom(seconds: number): Promise<void> {
    this.stopAt = null;
    if (!(await this.load()) || !this.audio) return;
    this.audio.currentTime = seconds;
    await this.start();
    announce(t("playback.from", { time: formatTimestamp(seconds) }));
  }

  /** Plays from `start` to `end` and stops there, to check a clip (#103). */
  async playRange(start: number, end: number): Promise<void> {
    if (!(await this.load()) || !this.audio) return;
    this.audio.currentTime = start;
    this.stopAt = end;
    await this.start();
  }

  async toggle(): Promise<void> {
    this.stopAt = null;
    if (this.playing && this.audio) {
      this.audio.pause();
      announce(t("playback.paused", { time: formatTimestamp(this.audio.currentTime) }));
      return;
    }
    if (!(await this.load()) || !this.audio) return;
    await this.start();
    announce(t("playback.from", { time: formatTimestamp(this.audio.currentTime) }));
  }

  skip(delta: number): void {
    if (!this.audio || !this.visible) return;
    const end = this.duration ?? Number.POSITIVE_INFINITY;
    this.audio.currentTime = Math.min(Math.max(0, this.audio.currentTime + delta), end);
    announce(formatTimestamp(this.audio.currentTime));
  }

  /** Speed of playback (#97), remembered in the settings. */
  get rate(): number {
    return settings.playbackRate;
  }

  setRate(rate: number): void {
    if (!PLAYBACK_RATES.includes(rate)) return;
    void setSetting("playbackRate", rate);
    this.applyRate(rate);
    announce(t("playback.rateSet", { rate: formatRate(rate, i18n.locale) }));
  }

  /** The next faster (+1) or slower (−1) speed; stays at the ends. */
  stepRate(direction: 1 | -1): void {
    const i = PLAYBACK_RATES.indexOf(this.rate);
    const next = PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, Math.max(0, (i < 0 ? 1 : i) + direction))];
    this.setRate(next);
  }

  /** A new source resets the speed, so it is set again with every start. */
  private applyRate(rate = this.rate): void {
    if (!this.audio) return;
    this.audio.preservesPitch = true;
    this.audio.defaultPlaybackRate = rate;
    this.audio.playbackRate = rate;
  }

  async close(): Promise<void> {
    this.audio?.pause();
    this.audio?.removeAttribute("src");
    this.audio?.load();
    this.visible = false;
    this.playing = false;
    this.error = null;
    this.loadedFor = null;
    this.recording = null;
    this.current = 0;
    this.duration = null;
    const wav = this.wav;
    this.wav = null;
    if (wav) await invoke("discard_audio", { path: wav }).catch(() => {});
  }

  private async start(): Promise<void> {
    this.visible = true;
    this.applyRate();
    try {
      await this.audio?.play();
    } catch {
      // A failed load reports through the error event.
    }
  }

  /** The recording of the open transcript, asking once if needed (#60); null without. */
  async locate(): Promise<string | null> {
    const context = this.context;
    if (!context) return null;
    const path = await invoke<string | null>("find_recording", {
      mdPath: context.mdPath,
      source: context.source,
      chosen: settings.recordings[context.mdPath] ?? null,
    });
    return path ?? (await this.choose(context));
  }

  /** Finds the recording (asking once if needed) and sets the source. */
  private async load(): Promise<boolean> {
    const context = this.context;
    if (!context || !this.audio) return false;
    if (this.loadedFor === context.mdPath && this.audio.src) return true;
    this.error = null;
    this.visible = true;
    let path = await invoke<string | null>("find_recording", {
      mdPath: context.mdPath,
      source: context.source,
      chosen: settings.recordings[context.mdPath] ?? null,
    });
    if (!path) path = await this.choose(context);
    if (!path) {
      this.visible = false;
      return false;
    }
    this.recording = path;
    this.loadedFor = context.mdPath;
    this.name = path.split(/[\\/]/).pop() ?? path;
    if (NATIVE_EXTENSIONS.includes(extensionOf(path))) {
      this.audio.src = convertFileSrc(path);
      return true;
    }
    return this.fallBackToWav();
  }

  private async choose(context: PlaybackContext): Promise<string | null> {
    announce(t("playback.notFound"));
    const chosen = await openDialog({
      title: t("playback.choose"),
      multiple: false,
      directory: false,
      filters: [{ name: t("import.filterName"), extensions: context.extensions }],
    });
    if (typeof chosen !== "string") return null;
    const path = await invoke<string | null>("find_recording", {
      mdPath: context.mdPath,
      source: null,
      chosen,
    });
    if (path) await setSetting("recordings", { ...settings.recordings, [context.mdPath]: path });
    return path;
  }

  /** Plays a WAV of the recording when WebKit cannot play the file itself. */
  private async fallBackToWav(): Promise<boolean> {
    const context = this.context;
    if (!context || !this.recording || !this.audio || this.wav) {
      if (this.wav || !this.recording) this.error = t("playback.failed");
      return false;
    }
    this.loading = true;
    try {
      const prepared = await invoke<{ wavPath: string }>("prepare_audio", {
        source: { location: { kind: "file", value: this.recording }, track: 0, speaker: null },
      });
      this.wav = prepared.wavPath;
      const allowed = await invoke<string | null>("find_recording", {
        mdPath: context.mdPath,
        source: null,
        chosen: prepared.wavPath,
      });
      if (!allowed) throw new Error("not allowed");
      const at = this.audio.currentTime;
      this.audio.src = convertFileSrc(allowed);
      this.audio.currentTime = at;
      return true;
    } catch {
      this.error = t("playback.failed");
      announce(this.error);
      return false;
    } finally {
      this.loading = false;
    }
  }
}

/** "1,25×" with the separator of the language. */
export function formatRate(rate: number, locale: Locale): string {
  return `${formatNumber(rate, locale, 2)}×`;
}

export const player = new Player();
