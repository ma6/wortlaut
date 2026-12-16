import { describe, expect, it } from "vitest";
import {
  blocksFor,
  buildRegions,
  changedRegions,
  chunkDetections,
  chunkLanguages,
  chunksFor,
  unsureChunks,
  mainLanguage,
  mergeSame,
  regionsOverTime,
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

describe("chunksFor", () => {
  it("joins one person's segments with short gaps and drops short stretches", () => {
    expect(chunksFor([seg(0, 0, 4), seg(0, 4.5, 9), seg(1, 9.2, 11), seg(0, 11.5, 13), seg(0, 20, 26)])).toEqual([
      { start: 0, end: 9, speaker: 0 },
      { start: 20, end: 26, speaker: 0 },
    ]);
  });

  it("cuts long stretches into equal pieces of at most 30 s", () => {
    expect(chunksFor([seg(1, 10, 80)])).toEqual([
      { start: 10, end: 10 + 70 / 3, speaker: 1 },
      { start: 10 + 70 / 3, end: 10 + 140 / 3, speaker: 1 },
      { start: 10 + 140 / 3, end: 80, speaker: 1 },
    ]);
  });
});

describe("blocks", () => {
  const chunks = [
    { start: 0, end: 10, speaker: 0 },
    { start: 11, end: 20, speaker: 1 },
    { start: 21, end: 35, speaker: 0 },
    { start: 36, end: 45, speaker: 1 },
    { start: 46, end: 56, speaker: 0 },
    { start: 300, end: 305, speaker: 1 },
  ];

  it("joins one person's stretches up to 30 s of speech within two minutes", () => {
    expect(blocksFor(chunks)).toEqual([[0, 2], [1, 3], [4], [5]]);
  });

  it("looks again at the stretches of unsure blocks only", () => {
    const blocks = blocksFor(chunks);
    const found = [detection("de", 0.99), detection("de", 0.7), detection("en", 0.6), null];
    expect(unsureChunks(blocks, found)).toEqual([1, 3]);
  });

  it("gives each stretch its own detection or its block's", () => {
    const blocks = blocksFor(chunks);
    const found = [detection("de", 0.99), detection("de", 0.7), detection("en", 0.96), null];
    const own = new Map([
      [1, detection("en", 0.95)],
      [3, null],
    ]);
    expect(chunkDetections(chunks.length, blocks, found, own)).toEqual([
      found[0],
      own.get(1),
      found[0],
      null,
      found[2],
      null,
    ]);
  });
});

describe("regions over time", () => {
  const allowed = ["de", "en"];
  const bothGerman = new Map([
    [0, "de"],
    [1, "de"],
  ]);

  it("follows a switch of the whole interview, for both people", () => {
    const segments = [seg(0, 0, 20), seg(1, 21, 40), seg(0, 41, 60), seg(1, 61, 80)];
    const chunks = chunksFor(segments);
    const detections = [detection("de", 0.95), detection("de", 0.9), detection("en", 0.97), detection("en", 0.93)];
    expect(regionsOverTime(segments, bothGerman, chunks, detections, 80, "de", allowed)).toEqual([
      { start: 0, end: 40.5, language: "de" },
      { start: 40.5, end: 80, language: "en" },
    ]);
  });

  it("finds a short passage in another language", () => {
    const segments = [seg(1, 0, 30), seg(0, 31, 37), seg(1, 38, 70)];
    const chunks = chunksFor(segments);
    const detections = [detection("de", 0.95), detection("en", 0.93), detection("de", 0.95)];
    expect(regionsOverTime(segments, bothGerman, chunks, detections, 70, "de", allowed)).toEqual([
      { start: 0, end: 30.5, language: "de" },
      { start: 30.5, end: 37.5, language: "en" },
      { start: 37.5, end: 70, language: "de" },
    ]);
  });

  it("needs more certainty for short stretches and an input language", () => {
    const segments = [seg(1, 0, 30), seg(0, 31, 37), seg(1, 38, 70)];
    const chunks = chunksFor(segments);
    const unsure = [detection("de", 0.95), detection("en", 0.85), detection("de", 0.95)];
    expect(regionsOverTime(segments, bothGerman, chunks, unsure, 70, "de", allowed)).toEqual([
      { start: 0, end: 70, language: "de" },
    ]);
    const french = [detection("de", 0.95), detection("fr", 0.99), detection("de", 0.95)];
    expect(regionsOverTime(segments, bothGerman, chunks, french, 70, "de", allowed)).toHaveLength(1);
  });

  it("closes islands between two sure stretches of the same language", () => {
    expect(
      chunkLanguages(
        [
          { start: 0, end: 20, speaker: 0 },
          { start: 21, end: 40, speaker: 1 },
          { start: 41, end: 60, speaker: 0 },
        ],
        [detection("en", 0.95), detection("en", 0.6), detection("en", 0.9)],
        bothGerman,
        allowed,
        "de",
      ),
    ).toEqual(["en", "en", "en"]);
  });

  it("cuts a long segment where the language changes", () => {
    const segments = [seg(0, 0, 60)];
    const chunks = chunksFor(segments);
    const detections = [detection("de", 0.95), detection("en", 0.95)];
    expect(regionsOverTime(segments, bothGerman, chunks, detections, 60, "de", allowed)).toEqual([
      { start: 0, end: 30, language: "de" },
      { start: 30, end: 60, language: "en" },
    ]);
  });

  it("keeps one language per person without detections", () => {
    const segments = [seg(0, 1, 10), seg(1, 12, 30), seg(0, 31, 50)];
    expect(regionsOverTime(segments, langs, [], [], 55, "de", allowed)).toEqual(
      buildRegions(segments, langs, 55, "de"),
    );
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
