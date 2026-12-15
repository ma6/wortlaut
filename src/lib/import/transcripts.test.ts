import { describe, expect, it } from "vitest";
import {
  guessLanguage,
  looksLikeName,
  markdownToText,
  parseTime,
  parseTranscript,
  rtfToText,
  toMerged,
} from "./transcripts";

const MEET_EN = `Onboarding interview P07 - Transcript
Attendees
Anna Muster, Ben Beispiel

Transcript
00:00:00

Anna Muster: Hi Ben, thanks for joining.
Ben Beispiel: Sure, happy to help.
Anna Muster: Let's start with your first week.
It was busy, I guess?
00:05:00

Ben Beispiel: Quite busy, yes.
Meeting ended after 00:07:31 👋
`;

const MEET_DE = `Interview P08 – Transkript
Teilnehmer: Anna Muster, Clara von Berg

00:00:00
Anna Muster: Hallo Clara, schön, dass du da bist.
Clara von Berg: Gern. Meine Kollegin sagte: Das wird spannend.
Anna Muster: Erzähl mal.
Clara von Berg: Also, ich fange an.
Die Besprechung wurde nach 00:12:04 beendet.
`;

describe("parseTime", () => {
  it("reads hours, minutes and fractions", () => {
    expect(parseTime("01:02:03")).toBe(3723);
    expect(parseTime("2:03")).toBe(123);
    expect(parseTime("00:00:01.500")).toBe(1.5);
    expect(parseTime("soon")).toBeNull();
  });
});

describe("looksLikeName", () => {
  it("accepts names and rejects sentences", () => {
    expect(looksLikeName("Anna Muster")).toBe(true);
    expect(looksLikeName("Clara von Berg")).toBe(true);
    expect(looksLikeName("Person 1")).toBe(true);
    expect(looksLikeName("Sie sagte")).toBe(false);
    expect(looksLikeName("Attendees")).toBe(false);
    expect(looksLikeName("See https")).toBe(false);
  });
});

describe("Google Meet", () => {
  it("reads title, times, people and the end", () => {
    const parsed = parseTranscript(MEET_EN)!;
    expect(parsed.format).toBe("google-meet");
    expect(parsed.timing).toBe("approximate");
    expect(parsed.title).toBe("Onboarding interview P07");
    expect(parsed.durationSeconds).toBe(451);
    expect(parsed.turns).toEqual([
      { name: "Anna Muster", start: 0, end: null, text: "Hi Ben, thanks for joining." },
      { name: "Ben Beispiel", start: 0, end: null, text: "Sure, happy to help." },
      { name: "Anna Muster", start: 0, end: null, text: "Let's start with your first week. It was busy, I guess?" },
      { name: "Ben Beispiel", start: 300, end: null, text: "Quite busy, yes." },
    ]);
  });

  it("reads German transcripts and keeps a colon inside a turn", () => {
    const parsed = parseTranscript(MEET_DE)!;
    expect(parsed.format).toBe("google-meet");
    expect(parsed.title).toBe("Interview P08");
    expect(parsed.durationSeconds).toBe(724);
    expect(parsed.turns.map((t) => t.name)).toEqual(["Anna Muster", "Clara von Berg", "Anna Muster", "Clara von Berg"]);
    expect(parsed.turns[1].text).toBe("Gern. Meine Kollegin sagte: Das wird spannend.");
  });

  it("reads the Markdown export of Google Docs", () => {
    const md = `# Onboarding interview P07 \\- Transcript

### 00:00:00

**Anna Muster:** Hi Ben\\!

**Ben Beispiel:** Hello\\.
`;
    const parsed = parseTranscript(markdownToText(md))!;
    expect(parsed.format).toBe("google-meet");
    expect(parsed.title).toBe("Onboarding interview P07");
    expect(parsed.turns).toEqual([
      { name: "Anna Muster", start: 0, end: null, text: "Hi Ben!" },
      { name: "Ben Beispiel", start: 0, end: null, text: "Hello." },
    ]);
  });
});

describe("WebVTT", () => {
  it("reads Teams voices and joins cues of one person", () => {
    const vtt = `WEBVTT

1a2b/12-0
00:00:01.000 --> 00:00:04.500
<v Anna Muster>Hi Ben,</v>

1a2b/13-0
00:00:04.500 --> 00:00:06.000
<v Anna Muster>thanks for joining.</v>

1a2b/14-0
00:00:06.200 --> 00:00:08.000
<v Ben Beispiel>Sure &amp; happy.</v>
`;
    const parsed = parseTranscript(vtt)!;
    expect(parsed.format).toBe("vtt");
    expect(parsed.timing).toBe("exact");
    expect(parsed.durationSeconds).toBe(8);
    expect(parsed.turns).toEqual([
      { name: "Anna Muster", start: 1, end: 6, text: "Hi Ben, thanks for joining." },
      { name: "Ben Beispiel", start: 6.2, end: 8, text: "Sure & happy." },
    ]);
  });

  it("reads Zoom names before the text", () => {
    const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:03.000
Anna Muster: Hello there.

2
00:00:03.500 --> 00:00:05.000
Ben Beispiel: Hi.
`;
    expect(parseTranscript(vtt)!.turns.map((t) => [t.name, t.text])).toEqual([
      ["Anna Muster", "Hello there."],
      ["Ben Beispiel", "Hi."],
    ]);
  });
});

describe("plain text", () => {
  it("has exact times when every turn has one", () => {
    const parsed = parseTranscript("[00:00:03] Anna: Hallo.\n[00:00:09] Ben: Hi.\n")!;
    expect(parsed.format).toBe("text");
    expect(parsed.timing).toBe("exact");
    expect(parsed.turns.map((t) => t.start)).toEqual([3, 9]);
  });

  it("has no times without them", () => {
    const parsed = parseTranscript("Anna: Hallo.\nBen: Hi.\nwie geht's?\nAnna: Gut.\n")!;
    expect(parsed.timing).toBe("none");
    expect(parsed.turns[1].text).toBe("Hi. wie geht's?");
  });

  it("makes paragraphs without names into turns without a person", () => {
    const parsed = parseTranscript("Erster Absatz\nmit zwei Zeilen.\n\nZweiter Absatz.\n")!;
    expect(parsed.turns).toEqual([
      { name: null, start: null, end: null, text: "Erster Absatz mit zwei Zeilen." },
      { name: null, start: null, end: null, text: "Zweiter Absatz." },
    ]);
  });

  it("reads a one-off single word before a colon as text in long transcripts", () => {
    const lines = Array.from({ length: 6 }, (_, i) => `Anna: Frage ${i}\nBen: Antwort ${i}`).join("\n");
    const parsed = parseTranscript(`${lines}\nAlso: das war es.\n`)!;
    expect(new Set(parsed.turns.map((t) => t.name))).toEqual(new Set(["Anna", "Ben"]));
    expect(parsed.turns.at(-1)!.text).toBe("Antwort 5 Also: das war es.");
  });

  it("finds nothing in empty text", () => {
    expect(parseTranscript("  \n\n")).toBeNull();
  });
});

/** A backslash, so that no tool reads "\\u…" as an escape. */
const BS = String.fromCharCode(92);

describe("rtfToText", () => {
  it("drops the header and reads escapes", () => {
    const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fswiss Arial;}}{\colortbl;\red0\green0\blue0;}{\*\generator Test;}
\pard\f0\fs22 Anna M\'fcller: Gr\'fc\'dfe\{x\}\par
Ben: Hi ${BS}u8211? ok\tab end\par
}`;
    expect(rtfToText(rtf)).toBe("Anna Müller: Grüße{x}\nBen: Hi – ok\tend\n");
  });
});

describe("toMerged", () => {
  it("numbers people by first appearance and counts exact time", () => {
    const parsed = parseTranscript("[00:00:00] Anna: a\n[00:00:10] Ben: b\n[00:00:15] Anna: c\n")!;
    parsed.turns[0].end = 10;
    parsed.turns[1].end = 15;
    parsed.turns[2].end = 20;
    const { merged, names } = toMerged(parsed);
    expect(names).toEqual(["Anna", "Ben"]);
    expect(merged.turns.map((t) => t.speaker)).toEqual([0, 1, 0]);
    expect(merged.speakers).toEqual([
      { speaker: 0, seconds: 15 },
      { speaker: 1, seconds: 5 },
    ]);
  });

  it("counts no speaking time without exact times", () => {
    const { merged } = toMerged(parseTranscript(MEET_EN)!);
    expect(merged.speakers.every((s) => s.seconds === 0)).toBe(true);
  });
});

describe("guessLanguage", () => {
  it("tells German from English", () => {
    expect(guessLanguage("Ich glaube, das ist nicht so, und wir sind auch da.")).toBe("de");
    expect(guessLanguage("I think that is not the way and we go with it.")).toBe("en");
    expect(guessLanguage("Okay.")).toBeNull();
  });
});
