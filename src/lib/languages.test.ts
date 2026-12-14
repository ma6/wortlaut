import { describe, expect, it } from "vitest";
import { addableLanguages, languageOptions } from "./languages";
import { isLanguageList } from "./settings.svelte";

describe("languageOptions", () => {
  it("names and sorts languages in the UI language", () => {
    expect(languageOptions(["en", "de", "fr"], "de").map((l) => l.name)).toEqual([
      "Deutsch",
      "Englisch",
      "Französisch",
    ]);
    expect(languageOptions(["en", "de", "fr"], "en").map((l) => l.code)).toEqual(["en", "fr", "de"]);
  });
});

describe("addableLanguages", () => {
  it("leaves out the chosen ones", () => {
    expect(addableLanguages(["de", "en", "es"], ["de", "en"], "de")).toEqual([{ code: "es", name: "Spanisch" }]);
  });
});

describe("isLanguageList", () => {
  it("accepts whisper codes", () => {
    expect(isLanguageList(["de", "en", "haw", "yue"])).toBe(true);
  });

  it("rejects empty, duplicate and malformed lists", () => {
    expect(isLanguageList([])).toBe(false);
    expect(isLanguageList(["de", "de"])).toBe(false);
    expect(isLanguageList(["DE"])).toBe(false);
    expect(isLanguageList(["de-DE"])).toBe(false);
    expect(isLanguageList("de")).toBe(false);
  });
});
