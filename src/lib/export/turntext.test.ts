import { describe, expect, it } from "vitest";
import { renderTurnText, type TurnTextOptions } from "./turntext";
import type { Token } from "./fillers";

const OFF: TurnTextOptions = { mode: "verbatim", uncertainBelow: null, pausesFrom: null };
const ON: TurnTextOptions = { mode: "verbatim", uncertainBelow: 0.5, pausesFrom: 3 };

/** "word@start-end:p" */
function words(spec: string): Token[] {
  return spec.split(" ").map((w) => {
    const [text, rest] = w.split("@");
    const [range, p] = rest.split(":");
    const [start, end] = range.split("-").map(Number);
    return { text: text.replace(/_/g, " "), start, end, probability: Number(p ?? 0.9) };
  });
}

describe("renderTurnText", () => {
  it("writes the words as they are when both aids are off", () => {
    const w = words("Also@0-1:0.1 meistens@5-6:0.2 ich.@6-7");
    expect(renderTurnText(w, OFF, "de", null)).toBe("Also meistens ich.");
  });

  it("marks uncertain words and joins neighbours", () => {
    const w = words("Ich@0-1 geh@1-2:0.3 dann@2-3:0.2 in@3-3.5 die@3.5-4 Wunschliste.@4-5:0.4");
    expect(renderTurnText(w, ON, "de", null)).toBe("Ich ==geh dann== in die ==Wunschliste==.");
  });

  it("keeps punctuation outside the mark and starts a new mark after it", () => {
    const w = words("„Checkout“,@0-1:0.2 also@1-2:0.2 gut.@2-3");
    expect(renderTurnText(w, ON, "de", null)).toBe("„==Checkout==“, ==also== gut.");
  });

  it("inserts pauses from the threshold on", () => {
    const w = words("Also@0-1 meistens@7.4-8 ich@8-9 weiß@11.5-12 nicht.@12-13");
    expect(renderTurnText(w, ON, "de", null)).toBe("Also [Pause 6 s] meistens ich weiß nicht.");
    expect(renderTurnText(w, { ...ON, pausesFrom: 2 }, "de", null)).toBe(
      "Also [Pause 6 s] meistens ich [Pause 3 s] weiß nicht.",
    );
  });

  it("opens the turn with a pause after the previous speaker", () => {
    const w = words("Ja.@20-21");
    expect(renderTurnText(w, ON, "de", 15)).toBe("[Pause 5 s] Ja.");
    expect(renderTurnText(w, ON, "de", 18)).toBe("Ja.");
  });

  it("does not turn a removed filler into a pause", () => {
    const w = words("Ich@0-1 hab,@1-2 äh,@2-5 keine@5-6 Ahnung.@6-7");
    expect(renderTurnText(w, { ...ON, mode: "smoothed" }, "de", null)).toBe("Ich hab keine Ahnung.");
    const long = words("Ich@0-1 hab,@1-2 äh,@6-7 keine@7-8 Ahnung.@8-9");
    expect(renderTurnText(long, { ...ON, mode: "smoothed" }, "de", null)).toBe("Ich hab [Pause 4 s] keine Ahnung.");
  });

  it("works without timing or probability", () => {
    expect(renderTurnText([{ text: "Hallo" }, { text: "zusammen." }], ON, "de", null)).toBe("Hallo zusammen.");
  });
});
