import { describe, expect, it } from "vitest";
import { NNBSP } from "../format";
import { errorText, statusText, toEntries, type ModelInfo } from "./models";

const base = { fileName: "x", license: "MIT" };
const models: ModelInfo[] = [
  { ...base, id: "large-v3-turbo", kind: "whisper", sizeBytes: 1_624_555_275, status: { state: "installed" } },
  { ...base, id: "small", kind: "whisper", sizeBytes: 487_601_967, status: { state: "missing" } },
  { ...base, id: "seg", kind: "diarization", sizeBytes: 6_000_000, status: { state: "installed" } },
  { ...base, id: "emb", kind: "diarization", sizeBytes: 30_000_000, status: { state: "downloading", receivedBytes: 12_000_000 } },
];

describe("models", () => {
  it("groups diarization models into one entry", () => {
    const entries = toEntries(models);
    expect(entries.map((e) => e.key)).toEqual(["large-v3-turbo", "small", "diarization"]);
    const d = entries[2];
    expect(d.ids).toEqual(["seg", "emb"]);
    expect(d.sizeBytes).toBe(36_000_000);
    expect(d.status).toEqual({ state: "downloading", receivedBytes: 18_000_000 });
  });

  it("marks the group installed only when all parts are", () => {
    const all = models.map((m) => (m.kind === "diarization" ? { ...m, status: { state: "installed" as const } } : m));
    expect(toEntries(all)[2].status).toEqual({ state: "installed" });
    const none = models.map((m) => (m.kind === "diarization" ? { ...m, status: { state: "missing" as const } } : m));
    expect(toEntries(none)[2].status).toEqual({ state: "missing" });
  });

  it("describes progress with locale formatting", () => {
    const d = toEntries(models)[2];
    expect(statusText(d, "de")).toBe(`Wird geladen${NNBSP}… 50${NNBSP}% (18${NNBSP}MB von 36${NNBSP}MB)`);
    expect(statusText(toEntries(models)[0], "en")).toBe("Downloaded");
  });

  it("explains disk space errors with sizes", () => {
    const text = errorText({ code: "diskFull", detail: { needed: 1_600_000_000, available: 900_000_000 } }, "Genau", "de");
    expect(text).toBe(`Für Genau ist nicht genug Speicherplatz frei: 1,6${NNBSP}GB nötig, 900${NNBSP}MB frei. Gib Speicher frei und versuch es noch einmal.`);
    expect(errorText({ code: "somethingNew" as never }, "X", "en")).toBe("X could not be downloaded. Try again.");
  });
});
