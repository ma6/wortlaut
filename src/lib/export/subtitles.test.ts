import { describe, expect, it } from "vitest";
import { cues, LINE_CHARS, pieces, plainText, turnBlocks, wrap } from "./cues";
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
    // Work notes stay out (#72), marks stay in (#71).
    expect(plainText("Ja <!-- reinhören --> genau [lacht].")).toBe("Ja genau [lacht].");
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

  it("never lets cues overlap when two turns share a second", () => {
    const shared = "**A** [00:09:01]\n\nOkay.\n\n**B** [00:09:01]\n\nSo pronunciation, fluency and coherence.\n";
    const c = cues(turnBlocks(shared), 600);
    c.slice(1).forEach((cue, i) => expect(cue.start).toBeGreaterThanOrEqual(c[i].end));
    c.forEach((cue) => expect(cue.end).toBeGreaterThan(cue.start));
  });

  it("keeps SRT lines short with the speaker's name in front", () => {
    const long = "**Person 2** [00:00:00]\n\nDefinitely not, because magazine is like something I never really read at all these days.\n";
    const lines = toSrt(cues(turnBlocks(long), 20))
      .split("\n")
      .filter((l) => l !== "" && !/^\d/.test(l));
    expect(lines.every((l) => l.length <= LINE_CHARS + 4)).toBe(true);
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
