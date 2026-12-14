import { describe, expect, it } from "vitest";
import { dictionaries, keysOf, t, toLocale } from "./index.svelte";

describe("i18n", () => {
  it("has the same keys in German and English", () => {
    expect(keysOf(dictionaries.de).sort()).toEqual(keysOf(dictionaries.en).sort());
  });

  it("has no empty texts", () => {
    for (const locale of ["de", "en"] as const) {
      for (const key of keysOf(dictionaries[locale])) {
        expect(t(key, undefined, locale).trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });

  it("never uses all caps or exclamation marks (Dessau writing rules)", () => {
    for (const locale of ["de", "en"] as const) {
      for (const key of keysOf(dictionaries[locale])) {
        const text = t(key, undefined, locale);
        expect(text, `${locale}:${key}`).not.toMatch(/!/);
        expect(text, `${locale}:${key}`).not.toMatch(/\b[A-ZÄÖÜ]{4,}\b/);
      }
    }
  });

  it("maps language tags to supported locales", () => {
    expect(toLocale("de-AT")).toBe("de");
    expect(toLocale("en-GB")).toBe("en");
    expect(toLocale("fr")).toBe("en");
    expect(toLocale(undefined)).toBe("en");
  });

  it("interpolates placeholders and falls back to the key", () => {
    expect(t("settings.language.system", { language: "Deutsch" }, "de")).toBe("System (Deutsch)");
    expect(t("does.not.exist", undefined, "de")).toBe("does.not.exist");
  });
});
