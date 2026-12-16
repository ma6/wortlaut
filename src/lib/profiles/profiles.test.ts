import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS } from "../options";
import { defaultPeople } from "../export/people";
import type { Merged } from "../transcribe/types";
import {
  AUTO_LANGUAGE,
  changedFields,
  copyName,
  defaultProfileOptions,
  isProfileId,
  profileOf,
  STANDARD_ID,
  transcriptionOptions,
  validateProfile,
} from "./profiles";
import { profileStore } from "./store.svelte";
import { importer } from "../import/importer.svelte";

describe("validateProfile", () => {
  it("fills in missing fields with the defaults", () => {
    const profile = validateProfile({ id: "a-1", name: "  Onboarding ", options: { mode: "smoothed" } }, "small");
    expect(profile).toEqual({
      id: "a-1",
      name: "Onboarding",
      options: { ...defaultProfileOptions("small"), mode: "smoothed" },
    });
  });

  it("replaces broken values and keeps good ones", () => {
    const profile = validateProfile(
      {
        id: "b",
        name: "B",
        options: {
          mode: "loud",
          glossary: ["Wortlaut", 3, "", "Figma"],
          replacements: [{ from: "Kann Bann", to: "Kanban" }, { from: 3 }],
          uncertainBelow: 7,
          pausesFrom: null,
          language: "Deutsch",
          model: "huge",
          speakers: 9,
          roles: ["observer", "boss"],
          study: 42,
          moderator: "Søren",
        },
      },
      "large-v3-turbo",
    );
    expect(profile?.options).toEqual({
      ...defaultProfileOptions("large-v3-turbo"),
      glossary: ["Wortlaut", "Figma"],
      replacements: [{ from: "Kann Bann", to: "Kanban" }],
      pausesFrom: null,
      roles: ["observer", null],
      moderator: "Søren",
    });
  });

  it("refuses files without a usable id or name", () => {
    expect(validateProfile({ id: "../x", name: "X" }, "small")).toBeNull();
    expect(validateProfile({ id: "x", name: " " }, "small")).toBeNull();
    expect(validateProfile([], "small")).toBeNull();
    expect(isProfileId(STANDARD_ID)).toBe(true);
  });
});

describe("profile helpers", () => {
  it("finds the fields that differ", () => {
    const a = defaultProfileOptions("small");
    const b = { ...a, glossary: ["Figma"], language: "de" };
    expect([...changedFields(a, b)].sort()).toEqual(["glossary", "language"]);
    expect(changedFields(a, structuredClone(a)).size).toBe(0);
  });

  it("names copies without clashes", () => {
    expect(copyName("Interviews", [], "Kopie")).toBe("Interviews (Kopie)");
    expect(copyName("Interviews", ["Interviews (Kopie)"], "Kopie")).toBe("Interviews (Kopie 2)");
    expect(copyName("Interviews (Kopie)", ["Interviews (Kopie)"], "Kopie")).toBe("Interviews (Kopie 2)");
  });

  it("keeps only the transcription options", () => {
    expect(transcriptionOptions(defaultProfileOptions("small"))).toEqual(DEFAULT_OPTIONS);
  });

  it("gives people the roles of the profile", () => {
    const merged = { speakers: [0, 1, 2].map((speaker) => ({ speaker, seconds: 1 })), turns: [] } as unknown as Merged;
    expect(defaultPeople(merged, ["participant", "moderator"]).map((p) => p.role)).toEqual([
      "participant",
      "moderator",
      "participant",
    ]);
    expect(defaultPeople(merged).map((p) => p.role)).toEqual(["moderator", "participant", "participant"]);
  });
});

describe("profiles in use", () => {
  it("creates Standard and refuses to delete it", async () => {
    await profileStore.load();
    expect(profileStore.list.map((p) => p.id)).toEqual([STANDARD_ID]);
    await profileStore.remove(STANDARD_ID);
    expect(profileStore.get(STANDARD_ID)).toBeDefined();
  });

  it("duplicates a stored profile under a free name", async () => {
    await profileStore.load();
    const first = await profileStore.duplicate(STANDARD_ID);
    const second = await profileStore.duplicate(STANDARD_ID);
    expect(first?.name).toBe("Standard (Copy)");
    expect(second?.name).toBe("Standard (Copy 2)");
    expect(first?.options).toEqual(profileStore.get(STANDARD_ID)?.options);
    await profileStore.remove(first!.id);
    await profileStore.remove(second!.id);
  });

  it("changes for one recording leave the profile as it is", async () => {
    await profileStore.load();
    const profile = await profileStore.create("Onboarding", {
      ...defaultProfileOptions("small"),
      glossary: ["Figma"],
      language: "de",
    });
    importer.applyProfile(profile);
    expect(importer.language).toBe("de");
    expect(importer.changed.size).toBe(0);

    importer.options = { ...importer.options, glossary: ["Figma", "Miro"] };
    importer.chooseLanguage(AUTO_LANGUAGE);
    importer.setModel("large-v3-turbo");
    expect([...importer.changed].sort()).toEqual(["glossary", "language", "model"]);
    expect(profileStore.get(profile.id)?.options.glossary).toEqual(["Figma"]);
    expect(profileStore.get(profile.id)?.options.model).toBe("small");

    await importer.updateProfile();
    expect(profileStore.get(profile.id)?.options.glossary).toEqual(["Figma", "Miro"]);
    expect(importer.changed.size).toBe(0);
    await profileStore.remove(profile.id);
  });
});

describe("profileOf (#64)", () => {
  const standard = { id: STANDARD_ID, name: "Standard", options: defaultProfileOptions("small") };
  const study = { id: "study", name: "Studie A", options: defaultProfileOptions("small") };
  const list = [standard, study];

  it("finds the profile by id, also after renaming", () => {
    expect(profileOf({ profile: "Old name", profileId: "study" }, list, standard)).toBe(study);
  });

  it("has none when the profile is gone", () => {
    expect(profileOf({ profile: "Studie A", profileId: "deleted" }, list, standard)).toBeNull();
    expect(profileOf({ profile: "Renamed", profileId: null }, list, standard)).toBeNull();
  });

  it("finds older transcripts by name and uses the preselected one without any", () => {
    expect(profileOf({ profile: "Studie A", profileId: null }, list, standard)).toBe(study);
    expect(profileOf({ profile: null, profileId: null }, list, standard)).toBe(standard);
  });
});
