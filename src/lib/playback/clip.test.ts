import { describe, expect, it } from "vitest";
import { clipPath, clipRange, formatClipTime, parseClipTime, MARGIN_SECONDS } from "./clip";

const BODY = [
  "**Søren Kühn** [00:00:10]",
  "Erzähl mal, wie du normalerweise einkaufst.",
  "",
  "**Łucja Wiśniewska** [00:00:30]",
  "Also meistens schaue ich zuerst in die Wunschliste.",
  "",
].join("\n");

describe("clip", () => {
  it("estimates start and end within the turns, with a margin", () => {
    const from = BODY.indexOf("Also");
    const to = BODY.indexOf("Wunschliste.") + "Wunschliste.".length;
    const range = clipRange(BODY, from, to, 60)!;
    expect(range.start).toBeCloseTo(30 - MARGIN_SECONDS);
    expect(range.end).toBeGreaterThan(55);
    expect(range.end).toBeLessThanOrEqual(60);
  });

  it("runs over several turns", () => {
    const range = clipRange(BODY, BODY.indexOf("wie du"), BODY.indexOf("zuerst"), 60)!;
    expect(range.start).toBeGreaterThan(10);
    expect(range.start).toBeLessThan(30);
    expect(range.end).toBeGreaterThan(30);
  });

  it("has no range without timestamps", () => {
    expect(clipRange("Nur Text ohne Zeiten.", 0, 5, 60)).toBeNull();
  });

  it("names the clip after the transcript and the start", () => {
    expect(clipPath("/a/b/interview-p07.md", 754.4, false)).toBe("/a/b/interview-p07-00-12-34.m4a");
    expect(clipPath("C:\\a\\P07.md", 5, true)).toBe("C:\\a\\P07-00-00-05.mp4");
  });

  it("reads and writes times with tenths", () => {
    expect(formatClipTime(754.46)).toBe("00:12:34.5");
    expect(parseClipTime("00:12:34.5")).toBeCloseTo(754.5);
    expect(parseClipTime("12:34")).toBe(754);
    expect(parseClipTime("754,5")).toBe(754.5);
    expect(parseClipTime("abc")).toBeNull();
  });
});
