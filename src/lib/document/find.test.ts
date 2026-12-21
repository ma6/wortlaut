import { describe, expect, it } from "vitest";
import { findIn, lockedRanges, markdownMatches, matchFrom, replaceMatches, step } from "./find";

const BODY = [
  "**Søren Kühn** [00:00:03]",
  "Erzähl mal, wie Søren das sieht.",
  "",
  "**Łucja Wiśniewska** [00:00:11]",
  "Also meistens [Pause 4 s] schaue ich in die ==Wunschliste==. [lacht] <!-- Søren fragen -->",
  "",
].join("\n");

const plain = { caseSensitive: false };

describe("find", () => {
  it("finds without regard to case unless asked", () => {
    expect(findIn("Kanban, kanban, KANBAN", "kanban", plain)).toHaveLength(3);
    expect(findIn("Kanban, kanban, KANBAN", "kanban", { caseSensitive: true })).toEqual([{ from: 8, to: 14 }]);
  });

  it("takes the query literally", () => {
    expect(findIn("a.b axb (x)", ".", plain)).toEqual([{ from: 1, to: 2 }]);
    expect(findIn("a.b axb (x)", "(x)", plain)).toHaveLength(1);
    expect(findIn("abc", "", plain)).toEqual([]);
  });

  it("keeps the match as long as the query with non-ASCII letters", () => {
    const [m] = findIn("Die ÜBUNG läuft", "übung", plain);
    expect("Die ÜBUNG läuft".slice(m.from, m.to)).toBe("ÜBUNG");
  });

  it("locks heads, timestamps, pauses, marks and notes", () => {
    const locked = lockedRanges(BODY).map((r) => BODY.slice(r.from, r.to));
    expect(locked).toContain("**Søren Kühn** [00:00:03]");
    expect(locked).toContain("[Pause 4 s]");
    expect(locked).toContain("[lacht]");
    expect(locked).toContain("<!-- Søren fragen -->");
  });

  it("finds a name everywhere but replaces it only in what was said", () => {
    const matches = markdownMatches(BODY, "Søren", plain);
    expect(matches.map((m) => m.locked)).toEqual([true, false, true]);
    const next = replaceMatches(BODY, matches, "Sören");
    expect(next).toContain("**Søren Kühn** [00:00:03]");
    expect(next).toContain("wie Sören das");
    expect(next).toContain("<!-- Søren fragen -->");
  });

  it("never breaks a timestamp", () => {
    const next = replaceMatches(BODY, markdownMatches(BODY, "00:", plain), "x");
    expect(next).toBe(BODY);
  });

  it("replaces inside uncertain words and keeps the marks", () => {
    const next = replaceMatches(BODY, markdownMatches(BODY, "Wunschliste", plain), "Merkliste");
    expect(next).toContain("==Merkliste==");
  });

  it("starts at the cursor and wraps round", () => {
    const matches = [{ from: 2, to: 3 }, { from: 10, to: 11 }];
    expect(matchFrom(matches, 0)).toBe(0);
    expect(matchFrom(matches, 5)).toBe(1);
    expect(matchFrom(matches, 20)).toBe(0);
    expect(matchFrom([], 0)).toBeNull();
    expect(step(1, 2, 1)).toBe(0);
    expect(step(0, 2, -1)).toBe(1);
    expect(step(null, 3, -1)).toBe(2);
    expect(step(null, 0, 1)).toBeNull();
  });
});
