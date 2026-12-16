import { describe, expect, it } from "vitest";
import { estimateTime, groupSpans, nextAfter, spanKey, uncertainSpans } from "./review";

const BODY = [
  "**Søren Kühn** [00:00:10]",
  "Wir nutzen ==Kann Bann== im Team.",
  "",
  "**Łucja Wiśniewska** [00:00:30]",
  "Und ==kann bann,== auch bei ==Jira==.",
  "",
].join("\n");

describe("uncertainSpans", () => {
  it("finds every marked place with its words", () => {
    const spans = uncertainSpans(BODY, 60);
    expect(spans.map((s) => s.text)).toEqual(["Kann Bann", "kann bann,", "Jira"]);
    for (const s of spans) expect(BODY.slice(s.from, s.to)).toBe(`==${s.text}==`);
  });

  it("estimates the time within the turn, a little earlier", () => {
    const [first, second, third] = uncertainSpans(BODY, 60);
    expect(first.time).toBeGreaterThanOrEqual(10);
    expect(first.time).toBeLessThan(30);
    expect(second.time).toBeGreaterThanOrEqual(30);
    expect(third.time!).toBeGreaterThan(second.time!);
    expect(third.time!).toBeLessThan(60);
  });

  it("has no time without timestamps", () => {
    expect(uncertainSpans("Nur ==Text== hier.", null)[0].time).toBeNull();
  });

  it("uses the duration for the last turn and copes without one", () => {
    const body = "[00:01:00]\nEin langer Satz mit einem ==Wort== am Ende.";
    expect(uncertainSpans(body, null)[0].time).toBe(60);
    expect(uncertainSpans(body, 120)[0].time).toBeGreaterThan(60);
  });
});

describe("estimateTime", () => {
  it("never goes before the turn", () => {
    expect(estimateTime(10, 20, 0)).toBe(10);
    expect(estimateTime(10, 20, 0.5)).toBe(13);
    expect(estimateTime(10, null, 0.5)).toBe(10);
    expect(estimateTime(10, 20, 3)).toBe(18);
  });
});

describe("groupSpans", () => {
  it("groups by wording, most frequent first", () => {
    const groups = groupSpans(uncertainSpans(BODY, 60));
    expect(groups.map((g) => [g.key, g.indices])).toEqual([
      ["kann bann", [0, 1]],
      ["jira", [2]],
    ]);
    expect(groups[0].text).toBe("Kann Bann");
  });

  it("ignores case and punctuation around", () => {
    expect(spanKey("  Kann   Bann,")).toBe("kann bann");
    expect(spanKey("„Ähm“")).toBe("ähm");
  });
});

describe("nextAfter", () => {
  it("stays on the index after a decision, moves on after a skip", () => {
    expect(nextAfter(3, 1, false)).toBe(1);
    expect(nextAfter(3, 1, true)).toBe(2);
    expect(nextAfter(3, 2, true)).toBeNull();
    expect(nextAfter(2, 2, false)).toBeNull();
    expect(nextAfter(0, 0, false)).toBeNull();
  });
});
