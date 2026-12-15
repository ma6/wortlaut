import { describe, expect, it } from "vitest";
import {
  applyDetections,
  buildRegions,
  changedRegions,
  mainLanguage,
  mergeSame,
  regionsToRecheck,
  replaceSegments,
  speakerRanges,
  type Region,
} from "./regions";
import type { Detection, Segment, SpeakerSegment } from "./types";

const seg = (speaker: number, start: number, end: number): SpeakerSegment => ({ speaker, start, end });
const langs = new Map([
  [0, "de"],
  [1, "en"],
]);
const detection = (code: string, probability: number): Detection => ({
  language: code,
  probabilities: [{ code, probability }],
  topOverall: { code, probability },
});
const text = (start: number, end: number, t: string): Segment => ({
  start,
  end,
  text: t,
  noSpeechProbability: 0,
  words: [],
});

describe("speakerRanges", () => {
  it("collects what each person says", () => {
    const ranges = speakerRanges([seg(0, 0, 5), seg(1, 5, 9), seg(0, 9, 12), seg(1, 3, 3)]);
    expect(ranges.get(0)).toEqual([
      [0, 5],
      [9, 12],
    ]);
    expect(ranges.get(1)).toEqual([[5, 9]]);
  });
});

describe("buildRegions", () => {
  it("covers the whole recording with boundaries in the gaps", () => {
    const regions = buildRegions([seg(0, 1, 10), seg(1, 12, 30), seg(0, 31, 50)], langs, 55, "de");
    expect(regions).toEqual([
      { start: 0, end: 11, language: "de" },
      { start: 11, end: 30.5, language: "en" },
      { start: 30.5, end: 55, language: "de" },
    ]);
  });

  it("joins turns of the same language", () => {
    const same = new Map([
      [0, "de"],
      [1, "de"],
    ]);
    expect(buildRegions([seg(0, 0, 10), seg(1, 10, 20)], same, 20, "en")).toEqual([
      { start: 0, end: 20, language: "de" },
    ]);
  });

  it("gives a short interjection to its neighbours", () => {
    const regions = buildRegions([seg(1, 0, 20), seg(0, 20.5, 21.5), seg(1, 22, 40)], langs, 40, "de");
    expect(regions).toEqual([{ start: 0, end: 40, language: "en" }]);
  });

  it("uses the fallback for unknown people and empty separations", () => {
    expect(buildRegions([seg(5, 0, 10)], langs, 10, "fr")).toEqual([{ start: 0, end: 10, language: "fr" }]);
    expect(buildRegions([], langs, 10, "fr")).toEqual([{ start: 0, end: 10, language: "fr" }]);
  });
});

describe("re-checking long regions", () => {
  const regions: Region[] = [
    { start: 0, end: 30, language: "de" },
    { start: 30, end: 40, language: "en" },
    { start: 40, end: 70, language: "de" },
  ];

  it("only checks regions of 20 s and more", () => {
    expect(regionsToRecheck(regions)).toEqual([0, 2]);
  });

  it("switches only when sure and allowed", () => {
    const sure = applyDetections(regions, new Map([[2, detection("en", 0.9)]]), ["de", "en"]);
    expect(sure).toEqual([
      { start: 0, end: 30, language: "de" },
      { start: 30, end: 70, language: "en" },
    ]);
    expect(applyDetections(regions, new Map([[2, detection("en", 0.6)]]), ["de", "en"])).toEqual(regions);
    expect(applyDetections(regions, new Map([[2, detection("fr", 0.99)]]), ["de", "en"])).toEqual(regions);
  });
});

describe("mainLanguage", () => {
  it("is the language spoken longest", () => {
    expect(
      mainLanguage([
        { start: 0, end: 10, language: "de" },
        { start: 10, end: 45, language: "en" },
        { start: 45, end: 60, language: "de" },
      ]),
    ).toBe("en");
    expect(mainLanguage([])).toBeNull();
  });
});

describe("changing a person's language", () => {
  const before: Region[] = [
    { start: 0, end: 20, language: "de" },
    { start: 20, end: 40, language: "en" },
  ];

  it("only redoes regions that changed", () => {
    const after = mergeSame([
      { start: 0, end: 20, language: "de" },
      { start: 20, end: 40, language: "de" },
    ]);
    expect(changedRegions(before, after)).toEqual([{ start: 0, end: 40, language: "de" }]);
    expect(changedRegions(before, before)).toEqual([]);
  });

  it("swaps the segments of a changed region", () => {
    const segments = [text(1, 5, "Hallo"), text(21, 25, "Hello"), text(30, 35, "there")];
    const result = replaceSegments(segments, [{ start: 20, end: 40, language: "de" }], [text(21, 34, "Hallo da")]);
    expect(result.map((s) => s.text)).toEqual(["Hallo", "Hallo da"]);
  });
});
