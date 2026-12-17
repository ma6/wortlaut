import { describe, expect, it } from "vitest";
import { cleanTranscript, dropMadeUp, isCredit, normalizeMarks } from "./clean";
import { markOf, spokenMark } from "./marks";
import type { Segment, Transcript, Word } from "./types";

function words(text: string, start = 0, probability = 0.9): Word[] {
  return text.split(" ").map((w, i) => ({ text: w, start: start + i, end: start + i + 0.5, probability }));
}

function segment(text: string, noSpeech = 0.1, start = 0): Segment {
  return { start, end: start + 3, text: ` ${text}`, noSpeechProbability: noSpeech, words: words(text, start) };
}

function transcript(...segments: Segment[]): Transcript {
  return { model: "large-v3-turbo", language: "de", durationSeconds: 60, segments };
}

describe("made-up sentences (#73)", () => {
  it("drops subtitle credits and counts them", () => {
    const result = dropMadeUp(
      transcript(
        segment("Und dann hab ich bestellt."),
        segment("Untertitel im Auftrag des ZDF, 2017"),
        segment("Untertitel der Amara.org-Community"),
      ),
    );
    expect(result.segments.map((s) => s.text.trim())).toEqual(["Und dann hab ich bestellt."]);
    expect(result.removed).toBe(2);
  });

  it("knows credits in German and English", () => {
    for (const text of [
      "Untertitel von Stephanie Geiges",
      "Untertitelung des ZDF, 2020",
      "Subtitles by the Amara.org community",
      "Copyright WDR 2021",
      "SWR 2020",
    ]) {
      expect(isCredit(text), text).toBe(true);
    }
    for (const text of ["Die Untertitel waren zu klein.", "Ich schaue ZDF.", "Untertitel"]) {
      expect(isCredit(text), text).toBe(false);
    }
  });

  it("marks video endings uncertain only where whisper heard no speech", () => {
    const result = dropMadeUp(
      transcript(segment("Vielen Dank fürs Zuschauen!", 0.8), segment("Vielen Dank.", 0.1, 10)),
    );
    expect(result.segments[0].words.every((w) => w.probability === 0)).toBe(true);
    expect(result.segments[1].words.every((w) => w.probability === 0.9)).toBe(true);
    expect(result.removed).toBeUndefined();
  });

  it("leaves the phrase inside a real sentence alone", () => {
    const real = transcript(segment("To thank you for watching this video, I want to give you a course.", 0.9));
    expect(dropMadeUp(real)).toBe(real);
  });
});

describe("marks from whisper (#71)", () => {
  it("turns whisper's ways of writing sounds into marks", () => {
    for (const [inner, mark] of [
      ["lacht", "laugh"],
      ["LAUGHTER", "laugh"],
      ["Lachen", "laugh"],
      ["räuspert sich", "cough"],
      ["Musik", "noise"],
      ["unverständlich", "inaudible"],
      ["crosstalk", "crosstalk"],
    ] as const) {
      expect(spokenMark(inner), inner).toBe(mark);
    }
    expect(spokenMark("Firma")).toBeNull();
  });

  it("writes the mark in the language of the interface", () => {
    const t = transcript(segment("Ja (lacht) genau."), segment("Okay [LAUGHTER]."));
    const de = normalizeMarks(t, "de");
    expect(de.segments.map((s) => s.text.trim())).toEqual(["Ja [lacht] genau.", "Okay [lacht]."]);
    expect(de.segments[0].words.map((w) => w.text)).toEqual(["Ja", "[lacht]", "genau."]);
    expect(de.segments[1].words.map((w) => w.text)).toEqual(["Okay", "[lacht]."]);
    expect(normalizeMarks(t, "en").segments[0].text.trim()).toBe("Ja [laughs] genau.");
  });

  it("joins a mark over several words and makes it certain", () => {
    const t = transcript({ ...segment("Na (räuspert sich) gut"), words: words("Na (räuspert sich) gut", 0, 0.2) });
    const out = normalizeMarks(t, "de").segments[0].words;
    expect(out.map((w) => w.text)).toEqual(["Na", "[hustet]", "gut"]);
    expect(out[1]).toMatchObject({ start: 1, end: 2.5, probability: 1 });
  });

  it("leaves other brackets and stars as they are", () => {
    const t = transcript(segment("Bei (der Firma) und *wirklich* wichtig"));
    expect(normalizeMarks(t, "de")).toBe(t);
  });

  it("recognises marks of both languages when reading", () => {
    expect(markOf("lacht")).toBe("laugh");
    expect(markOf("Laughs")).toBe("laugh");
    expect(markOf("Firma")).toBeNull();
  });
});

describe("cleanTranscript", () => {
  it("drops, marks and replaces in one go", () => {
    const result = cleanTranscript(
      transcript(segment("Kreta Ohr (lacht)"), segment("Untertitel im Auftrag des ZDF")),
      { replacements: [{ from: "Kreta Ohr", to: "Kreator" }], locale: "de" },
    );
    expect(result.segments.map((s) => s.text.trim())).toEqual(["Kreator [lacht]"]);
    expect(result.removed).toBe(1);
  });
});
