import { describe, expect, it } from "vitest";
import { buildPrompt, MAX_PROMPT_CHARS } from "./prompt";
import { parseGlossary } from "../options";

describe("buildPrompt", () => {
  it("puts filler words first in verbatim mode", () => {
    expect(buildPrompt("verbatim", ["Checkout", "Wunschliste"], "de")).toBe(
      "Ähm, also, äh, ich mein, hm, ja. Checkout, Wunschliste.",
    );
    expect(buildPrompt("verbatim", [], "en")).toBe("Um, so, uh, I mean, hmm, yeah.");
  });

  it("uses only the glossary when smoothed or without a filler list", () => {
    expect(buildPrompt("smoothed", ["Checkout"], "de")).toBe("Checkout.");
    expect(buildPrompt("verbatim", ["Checkout"], "fr")).toBe("Checkout.");
    expect(buildPrompt("verbatim", ["Checkout"], null)).toBe("Checkout.");
    expect(buildPrompt("smoothed", [], "de")).toBeNull();
  });

  it("stops before the prompt gets too long", () => {
    const many = Array.from({ length: 200 }, (_, i) => `Begriff${i}`);
    const prompt = buildPrompt("verbatim", many, "de")!;
    expect(prompt.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
    expect(prompt.endsWith(".")).toBe(true);
  });
});

describe("parseGlossary", () => {
  it("splits lines and commas, trims and drops duplicates", () => {
    expect(parseGlossary(" Checkout \nWunschliste, checkout\n\n  Søren  Kühn ")).toEqual([
      "Checkout",
      "Wunschliste",
      "Søren Kühn",
    ]);
  });
});
