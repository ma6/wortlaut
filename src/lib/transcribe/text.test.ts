import { describe, expect, it } from "vitest";
import { toTranscribeError, transcribeErrorMessage } from "./text";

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
