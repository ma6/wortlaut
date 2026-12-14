import { describe, expect, it } from "vitest";
import { suggestedLanguage, toTranscribeError, transcribeErrorMessage } from "./text";

describe("toTranscribeError", () => {
  it("keeps known codes", () => {
    expect(toTranscribeError({ code: "cancelled" })).toEqual({ code: "cancelled" });
    expect(toTranscribeError({ code: "modelMissing", detail: "small" })).toEqual({
      code: "modelMissing",
      detail: "small",
    });
  });

  it("turns anything else into failed", () => {
    expect(toTranscribeError("boom")).toEqual({ code: "failed", detail: "boom" });
    expect(toTranscribeError({ code: "other" }).code).toBe("failed");
  });
});

describe("transcribeErrorMessage", () => {
  it("names the model in both languages", () => {
    expect(transcribeErrorMessage({ code: "modelMissing" }, "small", "de")).toContain("Schnell (small)");
    expect(transcribeErrorMessage({ code: "modelMissing" }, "small", "en")).toContain("small");
  });
});

describe("suggestedLanguage", () => {
  const detection = (code: string, probability: number) => ({
    language: "en",
    probabilities: [],
    topOverall: { code, probability },
  });

  it("suggests a clear language that is not an input language", () => {
    expect(suggestedLanguage(detection("es", 0.8), ["de", "en"])).toBe("es");
  });

  it("stays quiet when unsure or already an input language", () => {
    expect(suggestedLanguage(detection("es", 0.4), ["de", "en"])).toBeNull();
    expect(suggestedLanguage(detection("en", 0.9), ["de", "en"])).toBeNull();
    expect(suggestedLanguage({ language: null, probabilities: [], topOverall: null }, ["de"])).toBeNull();
  });
});
