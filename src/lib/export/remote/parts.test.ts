import { describe, expect, it } from "vitest";
import type { Meta } from "../../document/frontmatter";
import { transcriptFields } from "./fields";
import { inlines, splitLong, transcriptParts } from "./parts";

describe("transcript parts", () => {
  it("reads turns, marks, pauses and uncertain words", () => {
    const body = [
      "**Søren** [00:00:00]",
      "Hallo, ich bin ==Søren== [Pause 4 s] und **moderiere** [lacht].",
      "",
      "**A\\*B** [00:00:10]",
      "Bei \\[Firma\\] und [Firma] <!-- später prüfen --> gut.",
      "Zweite Zeile.",
      "",
      "Neuer Absatz.",
      "",
    ].join("\n");
    expect(transcriptParts(body)).toEqual({
      intro: [],
      turns: [
        {
          speaker: "Søren",
          time: "00:00:00",
          paragraphs: [
            [
              { kind: "text", text: "Hallo, ich bin " },
              { kind: "uncertain", text: "Søren" },
              { kind: "text", text: " " },
              { kind: "pause", text: "[Pause 4 s]" },
              { kind: "text", text: " und moderiere " },
              { kind: "mark", text: "[lacht]" },
              { kind: "text", text: "." },
            ],
          ],
        },
        {
          speaker: "A*B",
          time: "00:00:10",
          paragraphs: [
            [{ kind: "text", text: "Bei [Firma] und [Firma] gut. Zweite Zeile." }],
            [{ kind: "text", text: "Neuer Absatz." }],
          ],
        },
      ],
    });
  });

  it("never carries work notes", () => {
    const parts = transcriptParts("[00:00:03]\nJa <!-- Name nachfragen --> genau.\n");
    expect(JSON.stringify(parts)).not.toContain("nachfragen");
    expect(parts.turns[0]).toEqual({ speaker: null, time: "00:00:03", paragraphs: [[{ kind: "text", text: "Ja genau." }]] });
  });

  it("keeps text before the first turn and marks in English", () => {
    expect(transcriptParts("Vorwort.\n\n[00:00:01]\nYes [laughs].").intro).toEqual([[{ kind: "text", text: "Vorwort." }]]);
    expect(inlines("Yes [laughs]")[1]).toEqual({ kind: "mark", text: "[laughs]" });
    expect(inlines("a \\=\\=b\\=\\= _c_")).toEqual([{ kind: "text", text: "a ==b== c" }]);
  });

  it("splits long paragraphs after sentences", () => {
    const sentence = "Das ist ein Satz mit etwas Text. ";
    const long = inlines(sentence.repeat(10) + "==unsicher== Ende.");
    const split = splitLong(long, 100);
    expect(split.length).toBeGreaterThan(1);
    for (const p of split) expect(p.reduce((n, x) => n + x.text.length, 0)).toBeLessThanOrEqual(100);
    expect(split[0][0].text.endsWith(".")).toBe(true);
    expect(split.flat().some((x) => x.kind === "uncertain")).toBe(true);
    expect(splitLong([{ kind: "text", text: "kurz" }], 100)).toEqual([[{ kind: "text", text: "kurz" }]]);
    expect(splitLong([{ kind: "text", text: "x".repeat(250) }], 100).map((p) => p[0].text.length)).toEqual([100, 100, 50]);
  });
});

describe("transcript fields", () => {
  const meta: Meta = {
    title: "Interview P07",
    study: "Onboarding 2027",
    participant: "P07",
    moderator: "",
    recorded: "2026-12-14",
    source: null,
    duration: "00:47:12",
    language: "de",
    model: null,
    profile: null,
    profileId: null,
    speakers: [
      { name: "Moderation", role: "moderator", talkTime: null, talkShare: null },
      { name: "P07", role: "participant", talkTime: null, talkShare: null },
    ],
    pseudonymized: true,
  };

  it("leaves empty ones out", () => {
    const fields = transcriptFields(meta, "P07 – Einkauf");
    expect(fields.map((f) => f.key)).toEqual([
      "title",
      "study",
      "participant",
      "recorded",
      "duration",
      "language",
      "speakers",
      "pseudonymized",
    ]);
    expect(fields[0].text).toBe("P07 – Einkauf");
    expect(fields.find((f) => f.key === "duration")).toEqual({ key: "duration", text: "00:47:12", number: 47 });
    expect(fields.find((f) => f.key === "speakers")?.list).toEqual(["Moderation", "P07"]);
    expect(fields.find((f) => f.key === "pseudonymized")?.bool).toBe(true);
  });
});
