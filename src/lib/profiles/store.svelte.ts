// The option profiles of all windows (#13). Files live in
// <app data>/profiles, see profiles.rs; a change in one window reaches the
// others through the event profiles://changed.

import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { t } from "../i18n/index.svelte";
import { loadSettings, setSetting, settings, type WhisperModel } from "../settings.svelte";
import { copyName, STANDARD_ID, standardProfile, validateProfile, type Profile, type ProfileOptions } from "./profiles";

const CHANGED = "profiles://changed";

class ProfileStore {
  /** "Standard" first, then by name. */
  list = $state<Profile[]>([]);
  loaded = $state(false);
  private loading: Promise<void> | null = null;

  /** Reads the profiles once and creates "Standard" if it is missing. */
  load(): Promise<void> {
    this.loading ??= this.init();
    return this.loading;
  }

  private async init(): Promise<void> {
    await loadSettings();
    await this.reload();
    if (isTauri()) await listen(CHANGED, () => void this.reload());
  }

  async reload(): Promise<void> {
    const raw = isTauri() ? await invoke<unknown[]>("list_profiles").catch(() => []) : [];
    const profiles = raw
      .map((r) => validateProfile(r, settings.whisperModel))
      .filter((p): p is Profile => p !== null);
    if (!profiles.some((p) => p.id === STANDARD_ID)) {
      const standard = standardProfile(settings.whisperModel, t("profiles.standard"));
      profiles.unshift(standard);
      await this.write(standard);
    }
    this.list = sorted(profiles);
    this.loaded = true;
  }

  get(id: string): Profile | undefined {
    return this.list.find((p) => p.id === id);
  }

  /** The profile preselected for new recordings. */
  get preferred(): Profile {
    return this.get(settings.defaultProfile) ?? this.get(STANDARD_ID) ?? standardProfile(settings.whisperModel, "Standard");
  }

  async update(id: string, change: { name?: string; options?: Partial<ProfileOptions> }): Promise<void> {
    const profile = this.get(id);
    if (!profile) return;
    const name = change.name?.trim();
    const next: Profile = {
      ...profile,
      name: name ? name : profile.name,
      options: { ...profile.options, ...change.options },
    };
    await this.put(next);
  }

  async create(name: string, options: ProfileOptions): Promise<Profile> {
    const profile: Profile = {
      id: crypto.randomUUID(),
      name: this.freeName(name.trim() || t("profiles.unnamed")),
      // Options may come from this.list, a $state proxy structuredClone refuses.
      options: structuredClone($state.snapshot(options)) as ProfileOptions,
    };
    await this.put(profile);
    return profile;
  }

  async duplicate(id: string): Promise<Profile | null> {
    const profile = this.get(id);
    if (!profile) return null;
    const names = this.list.map((p) => p.name);
    return this.create(copyName(profile.name, names, t("profiles.copy")), profile.options);
  }

  /** "Standard" stays; it is the fallback for everything. */
  async remove(id: string): Promise<void> {
    if (id === STANDARD_ID || !this.get(id)) return;
    if (isTauri()) await invoke("delete_profile", { id });
    this.list = this.list.filter((p) => p.id !== id);
    if (settings.defaultProfile === id) await setSetting("defaultProfile", STANDARD_ID);
    await this.changed();
  }

  async setDefault(id: string): Promise<void> {
    if (this.get(id)) await setSetting("defaultProfile", id);
  }

  /** The setup chose a model; "Standard" follows it. */
  async setStandardModel(model: WhisperModel): Promise<void> {
    await this.load();
    await this.update(STANDARD_ID, { options: { model } });
  }

  /** A name not yet used by another profile. */
  freeName(name: string, except?: string): string {
    const taken = this.list.filter((p) => p.id !== except).map((p) => p.name);
    return taken.includes(name) ? copyName(name, taken, t("profiles.copy")) : name;
  }

  private async put(profile: Profile): Promise<void> {
    await this.write(profile);
    this.list = sorted([...this.list.filter((p) => p.id !== profile.id), profile]);
    await this.changed();
  }

  private async write(profile: Profile): Promise<void> {
    if (!isTauri()) return;
    const { id, name, options } = $state.snapshot(profile) as Profile;
    await invoke("save_profile", { id, profile: { name, options } });
  }

  private async changed(): Promise<void> {
    if (isTauri()) await emit(CHANGED);
  }
}

function sorted(profiles: Profile[]): Profile[] {
  return [...profiles].sort((a, b) =>
    a.id === STANDARD_ID ? -1 : b.id === STANDARD_ID ? 1 : a.name.localeCompare(b.name),
  );
}

export const profileStore = new ProfileStore();
