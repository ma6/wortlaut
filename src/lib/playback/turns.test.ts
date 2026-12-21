import { describe, expect, it } from "vitest";
import { backdropPieces, turnAt } from "./turns";

describe("the turn playing", () => {
  const turns = [{ time: 3 }, { time: 11 }, { time: 40 }];

  it("is the last one that has started", () => {
    expect(turnAt(turns, 0)).toBeNull();
    expect(turnAt(turns, 3)).toBe(0);
    expect(turnAt(turns, 10.9)).toBe(0);
    expect(turnAt(turns, 11)).toBe(1);
    expect(turnAt(turns, 600)).toBe(2);
    expect(turnAt([], 5)).toBeNull();
  });
});

describe("backdrop pieces", () => {
  it("keeps the whole text and nests a match in the turn playing", () => {
    const text = "Erzähl mal, wie Søren das sieht.";
    const pieces = backdropPieces(text, [
      { from: 0, to: text.length, cls: "playing" },
      { from: 16, to: 21, cls: "find" },
    ]);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
    expect(pieces).toEqual([
      { text: "Erzähl mal, wie ", cls: "playing" },
      { text: "Søren", cls: "playing find" },
      { text: " das sieht.", cls: "playing" },
    ]);
  });

  it("is one plain piece without marks; a caret is an empty mark", () => {
    expect(backdropPieces("abc", [])).toEqual([{ text: "abc", cls: "" }]);
    expect(backdropPieces("abc", [{ from: 1, to: 1, cls: "review" }])).toEqual([
      { text: "a", cls: "" },
      { text: "", cls: "review" },
      { text: "bc", cls: "" },
    ]);
    expect(backdropPieces("", [])).toEqual([]);
  });
});
