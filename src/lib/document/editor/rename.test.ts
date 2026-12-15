import { describe, expect, it } from "vitest";
import { headLineAt, headNameOfLine, isEmptiedHeadLine, renameSpeakerInMarkdown, setHeadName } from "./rename";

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

describe("source heads", () => {
  it("finds the line of the caret and the name of a head", () => {
    expect(headLineAt(body, 3)).toEqual({ line: 0, name: "Person 1" });
    expect(headLineAt(body, body.indexOf("Hallo") + 2)).toEqual({ line: 1, name: null });
    expect(headLineAt(body, body.indexOf("**Person 2**"))).toEqual({ line: 3, name: "Person 2" });
  });

  it("reads escaped names and sees emptied heads", () => {
    expect(headNameOfLine("**A\\*B** [00:00:05]")).toBe("A*B");
    expect(headNameOfLine("**Person 1** im Text")).toBeNull();
    expect(isEmptiedHeadLine("**** [00:00:05]")).toBe(true);
    expect(isEmptiedHeadLine("**Anna** [00:00:05]")).toBe(false);
  });

  it("puts a name back into a head line", () => {
    const emptied = body.replace("**Person 2**", "****");
    expect(setHeadName(emptied, 3, "Person 2")).toBe(body);
  });
});
