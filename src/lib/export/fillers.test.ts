import { describe, expect, it } from "vitest";
import { removeFillers } from "./fillers";

function smooth(text: string, language: string | null = "de"): string {
  const tokens = text.split(" ").map((t) => ({ text: t }));
  return removeFillers(tokens, language)
    .map((t) => t.text)
    .join(" ");
}

describe("removeFillers", () => {
  it("removes fillers and tidies commas", () => {
    expect(smooth("Ähm, also ich geh dann in die Wunschliste.")).toBe("Also ich geh dann in die Wunschliste.");
    expect(smooth("Ich hab, äh, keine Ahnung.")).toBe("Ich hab keine Ahnung.");
    expect(smooth("Ich hab äh keine Ahnung.")).toBe("Ich hab keine Ahnung.");
    expect(smooth("Ja, ähm.")).toBe("Ja.");
    expect(smooth("Das war's, hm. Dann weiter.")).toBe("Das war's. Dann weiter.");
  });

  it("capitalises a sentence that started with a filler", () => {
    expect(smooth("Gut. Äh, dann weiter.")).toBe("Gut. Dann weiter.");
    expect(smooth("So, um, I think so.", "en")).toBe("So I think so.");
    expect(smooth("Uh. yes.", "en")).toBe("Yes.");
  });

  it("keeps words with meaning and agreement", () => {
    expect(smooth("Mhm, also ja.")).toBe("Mhm, also ja.");
    expect(smooth("Like, you know, it's fine.", "en")).toBe("Like, you know, it's fine.");
    expect(smooth("Er kommt morgen.")).toBe("Er kommt morgen.");
    expect(smooth("Er kommt morgen.", null)).toBe("Er kommt morgen.");
    expect(smooth("Hmm, okay.", null)).toBe("Okay.");
  });

  it("leaves languages without a list alone", () => {
    expect(smooth("Euh, bon.", "fr")).toBe("Euh, bon.");
  });

  it("keeps timing and probability of the remaining words", () => {
    const out = removeFillers(
      [
        { text: "Ähm,", start: 0, end: 1, probability: 0.9 },
        { text: "gut.", start: 1, end: 2, probability: 0.4 },
      ],
      "de",
    );
    expect(out).toEqual([{ text: "Gut.", start: 1, end: 2, probability: 0.4 }]);
  });
});
