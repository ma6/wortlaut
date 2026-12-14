import { describe, expect, it } from "vitest";
import { errorMessage, extensionOf, fileName, languageName, toImportError, trackLabel } from "./text";

describe("import text", () => {
  it("normalises unknown rejections to an internal error", () => {
    expect(toImportError({ code: "noAudio" })).toEqual({ code: "noAudio" });
    expect(toImportError("boom")).toEqual({ code: "internal", detail: "boom" });
    expect(toImportError({ code: "somethingNew" }).code).toBe("internal");
  });

  it("says what is wrong and what to do", () => {
    const de = errorMessage({ code: "noAudio" }, ["mp4"], "de");
    expect(de).toBe("Diese Datei enthält keine Tonspur. Wähle eine Audio- oder Videodatei mit Ton.");
    const en = errorMessage({ code: "unsupportedType" }, ["mp4", "m4a"], "en");
    expect(en).toContain("mp4");
    expect(en).toContain("m4a");
  });

  it("describes tracks", () => {
    const track = { index: 1, codec: "aac", channels: 2, sampleRate: 48000, language: "deu", title: "Raum" };
    expect(trackLabel(track, "de")).toBe("Spur 2 · Raum · Deutsch · AAC · Stereo");
    expect(trackLabel({ ...track, title: null, language: null, channels: 6 }, "en")).toBe("Track 2 · AAC · 6 channels");
  });

  it("names languages and keeps unknown codes", () => {
    expect(languageName("eng", "de")).toBe("Englisch");
    expect(languageName("de", "en")).toBe("German");
    expect(languageName("qqq", "en")).toBe("qqq");
  });

  it("splits paths on both separators", () => {
    expect(fileName("/Users/søren/Interviews/P07 Kühn.MP4")).toBe("P07 Kühn.MP4");
    expect(fileName("C:\\Interviews\\p07.m4a")).toBe("p07.m4a");
    expect(extensionOf("/a/P07 Kühn.MP4")).toBe("mp4");
    expect(extensionOf("/a/.hidden")).toBe("");
    expect(extensionOf("/a/noext")).toBe("");
  });
});
