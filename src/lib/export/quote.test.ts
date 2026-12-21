import { describe, expect, it } from "vitest";
import { buildQuote, quoteText, type QuoteInput } from "./quote";
import type { Labels } from "../pseudonym/pseudonym";

const BODY = [
  "**Søren Kühn** [00:00:03]",
  "Erzähl mal, wie du normalerweise einkaufst.",
  "",
  "**Łucja Wiśniewska** [00:00:11]",
  "Also meistens [Pause 4 s] schaue ich zuerst in die ==Wunschliste==. [lacht] <!-- nochmal reinhören -->",
  "Søren kennt das ja.",
  "",
].join("\n");

const labels: Labels = {
  roles: { moderator: "Moderation", participant: "Teilnehmende Person", observer: "Beobachtung" },
  person: (letter) => `Person ${letter}`,
  organization: "Organisation",
  location: "Ort",
  speaker: (n) => `Person ${n}`,
  title: (p) => (p ? `Interview ${p}` : "Interview"),
};

function input(from: string, to: string, extra: Partial<QuoteInput> = {}): QuoteInput {
  const start = BODY.indexOf(from);
  const end = BODY.indexOf(to) + to.length;
  return {
    body: BODY,
    from: start,
    to: end,
    speakers: [
      { name: "Søren Kühn", role: "moderator" },
      { name: "Łucja Wiśniewska", role: "participant" },
    ],
    study: "Onboarding 2027",
    participant: "P07",
    locale: "de",
    ...extra,
  };
}

describe("quote", () => {
  it("names the person, the time of the turn and the study", () => {
    expect(buildQuote(input("Also meistens", "Wunschliste=="))).toBe(
      "„Also meistens [Pause 4 s] schaue ich zuerst in die Wunschliste“\n— Łucja Wiśniewska, 00:00:11, Onboarding 2027",
    );
  });

  it("leaves out notes and the marks of uncertain words, keeps marks", () => {
    const quote = buildQuote(input("schaue", "das ja."))!;
    expect(quote).not.toContain("reinhören");
    expect(quote).not.toContain("==");
    expect(quote).toContain("[lacht]");
    expect(quote).toContain("Wunschliste. [lacht] Søren kennt das ja.");
  });

  it("keeps the people of a selection over several turns", () => {
    const quote = buildQuote(input("wie du", "zuerst"))!;
    expect(quote.split("\n")).toEqual([
      "Søren Kühn [00:00:03]: „wie du normalerweise einkaufst.“",
      "Łucja Wiśniewska [00:00:11]: „Also meistens [Pause 4 s] schaue ich zuerst“",
      "— Onboarding 2027",
    ]);
  });

  it("leaves out a selected head and an empty study", () => {
    const quote = buildQuote(input("**Łucja", "zuerst", { study: " " }));
    expect(quote).toBe("„Also meistens [Pause 4 s] schaue ich zuerst“\n— Łucja Wiśniewska, 00:00:11");
  });

  it("uses English quotation marks in English", () => {
    expect(buildQuote(input("Søren kennt", "das ja.", { locale: "en" }))).toMatch(/^“Søren kennt das ja\.”/);
  });

  it("pseudonymises people and names in the text, and own terms", () => {
    const quote = buildQuote(
      input("Also meistens", "das ja.", {
        pseudonymise: { own: [{ term: "Wunschliste", placeholder: "Funktion" }], suggestions: new Map(), labels },
      }),
    )!;
    expect(quote).toContain("— P07, 00:00:11, Onboarding 2027");
    expect(quote).toContain("[Moderation] kennt das ja.");
    expect(quote).toContain("[Funktion]");
    expect(quote).not.toContain("Søren");
    expect(quote).not.toContain("Łucja");
  });

  it("is nothing without words", () => {
    expect(buildQuote(input("**Søren", "[00:00:03]"))).toBeNull();
  });

  it("cleans a cut note and emphasis", () => {
    expect(quoteText("Text <!-- halbe Not")).toBe("Text");
    expect(quoteText("tiz --> weiter")).toBe("weiter");
    expect(quoteText("Das ist *wirklich* **wichtig**.")).toBe("Das ist wirklich wichtig.");
  });
});
