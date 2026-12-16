import { describe, expect, it } from "vitest";
import { replaceTurnTexts, timeRange, turnSpans, turnsBetween, withLanguage, wordsPerTurn } from "./retranscribe";

const BODY = [
  "**Søren Kühn** [00:00:10]",
  "Erster Beitrag.",
  "",
  "**Łucja Wiśniewska** [00:00:30]",
  "Zweiter Beitrag,",
  "über zwei Zeilen.",
  "",
  "[00:01:00]",
  "Dritter.",
  "",
].join("\n");

describe("turnSpans", () => {
  it("finds heads, times and the text of each turn", () => {
    const turns = turnSpans(BODY);
    expect(turns.map((t) => t.time)).toEqual([10, 30, 60]);
    expect(turns.map((t) => BODY.slice(t.textFrom, t.textTo))).toEqual([
      "Erster Beitrag.",
      "Zweiter Beitrag,\nüber zwei Zeilen.",
      "Dritter.",
    ]);
  });
});

describe("turnsBetween", () => {
  const turns = turnSpans(BODY);
  it("takes the turn of a caret and all turns a selection touches", () => {
    const inSecond = BODY.indexOf("zwei Zeilen");
    expect(turnsBetween(turns, inSecond, inSecond)).toEqual([1, 1]);
    expect(turnsBetween(turns, BODY.indexOf("Erster"), BODY.indexOf("Dritter"))).toEqual([0, 2]);
    expect(turnsBetween(turns, 3, 3)).toEqual([0, 0]);
  });

  it("has nothing without turns", () => {
    expect(turnsBetween([], 0, 0)).toBeNull();
  });
});

describe("timeRange", () => {
  const turns = turnSpans(BODY);
  it("runs to the next turn, the last to the end of the recording", () => {
    expect(timeRange(turns, 0, 1, 90)).toEqual({ start: 10, end: 60 });
    expect(timeRange(turns, 2, 2, 90)).toEqual({ start: 60, end: 90 });
    expect(timeRange(turns, 2, 2, null)).toBeNull();
  });
});

describe("wordsPerTurn and replaceTurnTexts", () => {
  it("puts words into their turns and replaces only the texts", () => {
    const turns = turnSpans(BODY);
    const words = [
      { text: "First", start: 10.2 },
      { text: "turn.", start: 11 },
      { text: "Second.", start: 31 },
    ];
    const groups = wordsPerTurn(words, turns, 0, 1);
    expect(groups.map((g) => g.map((w) => w.text))).toEqual([["First", "turn."], ["Second."]]);
    const next = replaceTurnTexts(BODY, turns, 0, ["First turn.", "Second."]);
    expect(next).toBe(
      [
        "**Søren Kühn** [00:00:10]",
        "First turn.",
        "",
        "**Łucja Wiśniewska** [00:00:30]",
        "Second.",
        "",
        "[00:01:00]",
        "Dritter.",
        "",
      ].join("\n"),
    );
  });

  it("adds a line break after a head on the last line", () => {
    const body = "[00:00:01]";
    expect(replaceTurnTexts(body, turnSpans(body), 0, ["Text."])).toBe("[00:00:01]\nText.");
  });
});

describe("withLanguage", () => {
  it("keeps the main language first and adds the new one once", () => {
    expect(withLanguage([], "de", "en")).toEqual(["de", "en"]);
    expect(withLanguage(["de", "en"], "de", "en")).toEqual(["de", "en"]);
  });
});
