import { describe, expect, it } from "vitest";
import { findHints, suggestNames, type TurnText } from "./detect";

function turns(...lines: [number, string][]): TurnText[] {
  return lines.map(([speaker, text], i) => ({ speaker, text, start: i * 10 }));
}

function names(t: TurnText[], language: string | null = "de"): Record<number, string> {
  return Object.fromEntries([...suggestNames(t, language)].map(([k, v]) => [k, v.name]));
}

describe("suggestNames", () => {
  it("takes a clear introduction", () => {
    const t = turns(
      [0, "Hallo und willkommen. Mein Name ist Søren Kühn, ich moderiere heute."],
      [1, "Hallo! Ich heiße Łucja."],
    );
    expect(names(t)).toEqual({ 0: "Søren Kühn", 1: "Łucja" });
    expect(suggestNames(t, "de").get(1)?.quote).toBe("Ich heiße Łucja.");
  });

  it("works in English", () => {
    const t = turns([0, "Hi, my name is Søren and I'll guide you today."], [1, "Hi Søren, I'm Łucja."], [0, "Thanks, Łucja."]);
    expect(names(t, "en")).toEqual({ 0: "Søren", 1: "Łucja" });
  });

  it("needs a second hint for a weak introduction", () => {
    const alone = turns([0, "Ich bin die Łucja."], [1, "Schön."]);
    expect(names(alone)).toEqual({});
    const addressed = turns([1, "Ich bin die Łucja."], [0, "Danke, Łucja. Dann fangen wir an."]);
    expect(names(addressed)).toEqual({ 1: "Łucja" });
  });

  it("gives the address to the person spoken to", () => {
    const t = turns([0, "Danke, Łucja."], [1, "Gern."], [0, "Also, Łucja, erzähl mal."]);
    const hints = findHints(t, "de");
    expect(hints.map((h) => [h.speaker, h.name])).toEqual([[1, "Łucja"]]);
  });

  it("joins a first name with the full name", () => {
    const t = turns([0, "Hallo, ich bin Søren Kühn."], [1, "Hallo Søren."]);
    expect(names(t)).toEqual({ 0: "Søren Kühn" });
  });

  it("does not take jobs, roles or words for names", () => {
    const t = turns(
      [0, "Ich bin Designerin. Mein Name ist Product Owner."],
      [1, "Ich bin Student, hallo Leute! I'm Sure. Danke, Super."],
      [0, "Ich bin Teil des Teams. Ich heiße Deutsch."],
    );
    expect(findHints(t, null)).toEqual([]);
  });

  it("only looks at the first turns for introductions", () => {
    const t = turns([0, "Los."], [0, "Weiter."], [0, "Noch."], [0, "Mein Name ist Søren."]);
    expect(names(t)).toEqual({});
  });

  it("suggests nothing when the hints disagree", () => {
    const t = turns([0, "Mein Name ist Søren."], [1, "Hallo Jonas."], [0, "Ja."]);
    expect(names(t)).toEqual({});
  });

  it("suggests nothing when two people get the same name", () => {
    const t = turns([0, "Mein Name ist Søren."], [1, "Ich heiße Søren."]);
    expect(names(t)).toEqual({});
  });

  it("needs a capital letter", () => {
    const t = turns([0, "mein name ist gespannt, ich heiße willkommen."]);
    expect(findHints(t, "de")).toEqual([]);
  });
});
