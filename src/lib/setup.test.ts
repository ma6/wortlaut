import { describe, expect, it } from "vitest";
import { initialInputLanguages, setupNeeded } from "./setup";
import type { ModelEntry, ModelStatus } from "./models/models";

const entry = (key: string, state: ModelStatus["state"]): ModelEntry => ({
  key,
  ids: [key],
  sizeBytes: 1,
  status: state === "installed" || state === "missing" ? { state } : { state, receivedBytes: 0 },
});

describe("setupNeeded", () => {
  it("is not needed once done", () => {
    expect(setupNeeded(true, [])).toBe(false);
  });

  it("is unknown until the models are listed", () => {
    expect(setupNeeded(false, [])).toBeNull();
  });

  it("is not needed when everything is there", () => {
    const all = [entry("large-v3-turbo", "missing"), entry("small", "installed"), entry("diarization", "installed")];
    expect(setupNeeded(false, all)).toBe(false);
  });

  it("is needed while speech recognition or speaker separation is missing", () => {
    expect(setupNeeded(false, [entry("large-v3-turbo", "partial"), entry("diarization", "installed")])).toBe(true);
    expect(setupNeeded(false, [entry("large-v3-turbo", "installed"), entry("diarization", "downloading")])).toBe(true);
    // The optional name recognition is no speech recognition model.
    expect(setupNeeded(false, [entry("large-v3-turbo", "missing"), entry("diarization", "installed"), entry("names", "installed")])).toBe(true);
  });
});

describe("initialInputLanguages", () => {
  const whisper = ["en", "de", "fr", "no", "he"];

  it("takes the system language plus English", () => {
    expect(initialInputLanguages("de-DE", whisper)).toEqual(["de", "en"]);
    expect(initialInputLanguages("fr_CA", whisper)).toEqual(["fr", "en"]);
    expect(initialInputLanguages("en-AU", whisper)).toEqual(["en"]);
    expect(initialInputLanguages("nb-NO", whisper)).toEqual(["no", "en"]);
  });

  it("falls back to English", () => {
    expect(initialInputLanguages("tlh", whisper)).toEqual(["en"]);
    expect(initialInputLanguages(null, whisper)).toEqual(["en"]);
  });
});
