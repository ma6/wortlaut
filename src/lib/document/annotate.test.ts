import { describe, expect, it } from "vitest";
import { spaced } from "./annotate";

describe("spaced (#71)", () => {
  it("adds the spaces the text needs", () => {
    expect(spaced("a", "b", "[lacht]")).toBe(" [lacht] ");
    expect(spaced(" ", " ", "[lacht]")).toBe("[lacht]");
    expect(spaced("", "", "[lacht]")).toBe("[lacht]");
  });

  it("adds no space before punctuation", () => {
    expect(spaced("a", ".", "[lacht]")).toBe(" [lacht]");
    expect(spaced("a", ",", "[lacht]")).toBe(" [lacht]");
  });
});
