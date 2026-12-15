import { describe, expect, it } from "vitest";
import { withAdded, withMoved, withReplaced } from "./recent";

const list = ["a", "b", "c"];

describe("recent transcripts", () => {
  it("adds new paths on top and leaves known ones in place", () => {
    expect(withAdded(list, "d", 10)).toEqual(["d", "a", "b", "c"]);
    expect(withAdded(list, "c", 10)).toEqual(["a", "b", "c"]);
    expect(withAdded(list, "d", 3)).toEqual(["d", "a", "b"]);
  });

  it("replaces a path at its place", () => {
    expect(withReplaced(list, "b", "x", 10)).toEqual(["a", "x", "c"]);
    expect(withReplaced(list, "b", "c", 10)).toEqual(["a", "c"]);
    expect(withReplaced(list, "z", "x", 10)).toEqual(["x", "a", "b", "c"]);
  });

  it("moves a path", () => {
    expect(withMoved(list, "c", 0)).toEqual(["c", "a", "b"]);
    expect(withMoved(list, "a", 2)).toEqual(["b", "c", "a"]);
    expect(withMoved(list, "a", 9)).toEqual(["b", "c", "a"]);
    expect(withMoved(list, "z", 0)).toEqual(list);
  });
});
