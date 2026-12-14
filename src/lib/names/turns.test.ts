import { describe, expect, it } from "vitest";
import { isPlaceholderName, turnsFromBody } from "./turns";

describe("turnsFromBody", () => {
  it("reads heads and text and maps names to speakers", () => {
    const body = [
      "",
      "**Person 1** [00:00:03]",
      "Mein Name ist Søren.",
      "",
      "**Ł\\*cja** [00:01:02]",
      "Ich heiße Łucja.",
      "Zweite Zeile.",
      "",
      "**Fremd** [00:02:00]",
      "Nicht dabei.",
      "",
    ].join("\n");
    expect(turnsFromBody(body, ["Person 1", "Ł*cja"])).toEqual([
      { speaker: 0, name: "Person 1", text: "Mein Name ist Søren.", start: 3 },
      { speaker: 1, name: "Ł*cja", text: "Ich heiße Łucja.\nZweite Zeile.", start: 62 },
    ]);
  });
});

describe("isPlaceholderName", () => {
  it("knows the default names", () => {
    expect(isPlaceholderName("Person 2")).toBe(true);
    expect(isPlaceholderName("Søren")).toBe(false);
  });
});
