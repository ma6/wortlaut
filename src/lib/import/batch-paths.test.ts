import { describe, expect, it } from "vitest";
import { batchTarget, candidates } from "./batch-paths";

describe("batch paths", () => {
  it("saves next to the recording or in a folder", () => {
    expect(batchTarget("/a/b/P07.m4a", null)).toBe("/a/b/P07.md");
    expect(batchTarget("/a/b/P07.interview.mp4", "/out/")).toBe("/out/P07.interview.md");
  });

  it("never takes a name twice", () => {
    expect(candidates("/a/P07.md", 3)).toEqual(["/a/P07.md", "/a/P07 2.md", "/a/P07 3.md"]);
  });
});
