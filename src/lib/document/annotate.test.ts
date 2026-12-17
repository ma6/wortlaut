import { describe, expect, it } from "vitest";
import { commentOf, notePlace, notesIn, noteText, spaced, withoutNotes } from "./annotate";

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

describe("work notes (#72)", () => {
  const HEAD = /^(?:\*\*.+?\*\* )?\[\d{2}:\d{2}:\d{2}\][ \t]*$/;
  const isHead = (line: string) => HEAD.test(line);
  const body = "**P07** [00:00:03]\nErzähl mal, wie du planst.";

  it("keeps a note on one line that cannot close early", () => {
    expect(noteText("  nochmal\n reinhören -- wichtig ")).toBe("nochmal reinhören – wichtig");
    expect(commentOf("a-->b")).toBe("<!-- a–>b -->");
  });

  it("finds and removes notes", () => {
    const text = "Ja <!-- reinhören --> genau, <!--Begriff klären-->.";
    expect(notesIn(text).map((n) => n.text)).toEqual(["reinhören", "Begriff klären"]);
    expect(withoutNotes(text)).toBe("Ja genau,.");
  });

  it("never puts a note at the start of a line or into a head", () => {
    const textStart = body.indexOf("Erzähl");
    expect(notePlace(body, textStart, isHead)).toBe(textStart + "Erzähl".length);
    expect(notePlace(body, 3, isHead)).toBe(textStart + "Erzähl".length);
    expect(notePlace(body, body.indexOf("wie"), isHead)).toBe(body.indexOf("wie"));
  });
});
