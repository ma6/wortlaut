import { describe, expect, it } from "vitest";
import { cues, pieces, plainText, turnBlocks, wrap } from "./cues";
import { exportPath, toSrt, toTxt, toVtt } from "./subtitles";

const body = [
  "**Søren** [00:00:00]",
  "Hallo, wie geht's? Ich bin ==Søren== [Pause 4 s] und **moderiere** heute.",
  "",
  "**A\\*B** [00:00:10]",
  "Gut.",
  "",
].join("\n");

describe("subtitles", () => {
  it("reads turns as plain text", () => {
    expect(plainText("==äh== *so* \\*wirklich\\* [Pause 6 s] ja")).toBe("äh so *wirklich* ja");
    expect(turnBlocks(body)).toEqual([
      { start: 0, speaker: "Søren", text: "Hallo, wie geht's? Ich bin Søren und moderiere heute." },
      { start: 10, speaker: "A*B", text: "Gut." },
    ]);
    expect(turnBlocks("[00:00:03]\nOhne Personen.")).toEqual([{ start: 3, speaker: null, text: "Ohne Personen." }]);
  });

  it("splits at sentences, commas and words", () => {
    expect(pieces("Eins. Zwei? Drei!")).toEqual(["Eins.", "Zwei?", "Drei!"]);
    const long = "Das ist ein sehr langer Satz, der weitergeht und weitergeht, bis er nicht mehr in zwei Zeilen passt.";
    expect(pieces(long, 40).every((p) => p.length <= 40)).toBe(true);
    expect(wrap("kurz")).toEqual(["kurz"]);
    expect(wrap("Das ist ein Satz mit mehr als zweiundvierzig Zeichen.")).toHaveLength(2);
  });

  it("spreads the time of a turn over its sentences", () => {
    const c = cues(turnBlocks(body), 12);
    expect(c[0]).toMatchObject({ start: 0, speaker: "Søren", text: "Hallo, wie geht's?" });
    expect(c[1].speaker).toBeNull();
    expect(c[1].end).toBe(10);
    expect(c[2]).toMatchObject({ start: 10, end: 12, speaker: "A*B" });
    // Exact ends from the transcription.
    expect(cues(turnBlocks(body), 12, [6, 11])[1].end).toBe(6);
  });

  it("writes SRT, WebVTT and text", () => {
    const c = cues(turnBlocks(body), 12);
    const srt = toSrt(c);
    expect(srt.startsWith("1\n00:00:00,000 --> 00:00:03,")).toBe(true);
    expect(srt).toContain("Søren: Hallo, wie geht's?");
    const vtt = toVtt(c);
    expect(vtt.startsWith("WEBVTT\n\n00:00:00.000 --> ")).toBe(true);
    expect(vtt).toContain("<v Søren>Ich bin Søren und moderiere heute.");
    expect(vtt).toContain("<v A*B>Gut.");
    expect(toTxt("Interview", turnBlocks(body))).toBe(
      "Interview\n\nSøren [00:00:00]\nHallo, wie geht's? Ich bin Søren und moderiere heute.\n\nA*B [00:00:10]\nGut.\n",
    );
    expect(exportPath("/a/P07.md", "srt")).toBe("/a/P07.srt");
  });
});
