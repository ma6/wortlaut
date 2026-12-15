import { describe, expect, it } from "vitest";
import { renameSpeakerInMarkdown } from "./rename";

const body = [
  "**Person 1** [00:00:00]",
  "Hallo, ich bin **Person 1** im Text.",
  "",
  "**Person 2** [00:00:05]",
  "Hi.",
  "",
  "**Person 1** [00:01:10]",
  "Weiter.",
].join("\n");

describe("renameSpeakerInMarkdown", () => {
  it("renames every head of that person and nothing else", () => {
    const out = renameSpeakerInMarkdown(body, "Person 1", "Søren");
    expect(out).toContain("**Søren** [00:00:00]");
    expect(out).toContain("**Søren** [00:01:10]");
    expect(out).toContain("ich bin **Person 1** im Text.");
    expect(out).toContain("**Person 2** [00:00:05]");
  });

  it("reads and writes asterisks escaped", () => {
    const starred = renameSpeakerInMarkdown(body, "Person 2", "A*B");
    expect(starred).toContain("**A\\*B** [00:00:05]");
    expect(renameSpeakerInMarkdown(starred, "A*B", "Anna")).toContain("**Anna** [00:00:05]");
  });

  it("leaves the text alone for an empty or equal name", () => {
    expect(renameSpeakerInMarkdown(body, "Person 1", " ")).toBe(body);
    expect(renameSpeakerInMarkdown(body, "Person 1", "Person 1")).toBe(body);
    expect(renameSpeakerInMarkdown(body, "Nobody", "X")).toBe(body);
  });
});
