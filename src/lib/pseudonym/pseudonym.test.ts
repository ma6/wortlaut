import { describe, expect, it } from "vitest";
import { findHints, suggestNames } from "../names/detect";
import { turnsFromBody } from "../names/turns";
import { FrontMatter } from "../document/frontmatter";
import {
  buildTerms,
  findOccurrences,
  nameVariants,
  pseudonymise,
  speakerPseudonyms,
  textsForModel,
  type Labels,
} from "./pseudonym";

const labels: Labels = {
  roles: { moderator: "Moderation", participant: "Teilnehmende Person", observer: "Beobachtung" },
  person: (l) => `Person ${l}`,
  organization: "Organisation",
  location: "Ort",
  speaker: (n) => `Person ${n}`,
  title: (p) => (p ? `Interview ${p}` : "Interview"),
};

const original = [
  "---",
  "title: Interview mit Łucja Wiśniewska",
  "study: Onboarding 2027",
  "participant: P07",
  "moderator: Søren Kühn",
  "source: lucja-wisniewska.mp4",
  "speakers:",
  "  - name: Søren Kühn",
  "    role: moderator",
  "  - name: Łucja Wiśniewska",
  "    role: participant",
  "transcription:",
  "  model: large-v3-turbo",
  "  glossary:",
  "    - Wiśniewska-Methode",
  "    - Checkout",
  "pseudonyms:",
  "  - term: Zalando",
  "    placeholder: Firma",
  "---",
  "",
  "**Søren Kühn** [00:00:03]",
  "Hallo, ich bin Søren. Danke, Łucja, dass du da bist.",
  "",
  "**Łucja Wiśniewska** [00:00:11]",
  "Gern, Søren. Sørens Frage zuerst: Ich arbeite bei Zalando, mein Kollege Jonas auch. Frau Wiśniewska's Ansicht.",
  "",
  "**Søren Kühn** [00:00:20]",
  "Und Herr Kühn, also ich, fragt: Wie war Berlin?",
  "",
].join("\n");

function prepare(entities: { text: string; label: string }[] = []) {
  const front = FrontMatter.parse(original);
  const meta = front.meta();
  const turns = turnsFromBody(front.body, meta.speakers.map((s) => s.name));
  const terms = buildTerms({
    speakers: meta.speakers,
    participant: meta.participant,
    suggestions: suggestNames(turns, "de"),
    hints: findHints(turns, "de"),
    entities,
    own: front.pseudonyms(),
    labels,
  });
  return { front, terms, occurrences: findOccurrences(front.body, terms) };
}

describe("speakerPseudonyms", () => {
  it("uses the participant ID and numbers repeated roles", () => {
    const people = [
      { name: "A", role: "moderator" as const },
      { name: "B", role: "participant" as const },
      { name: "C", role: "moderator" as const },
      { name: "D", role: null },
    ];
    expect(speakerPseudonyms(people, "P07", labels)).toEqual(["Moderation 1", "P07", "Moderation 2", "Person 4"]);
    expect(speakerPseudonyms(people, "", labels)[1]).toBe("Teilnehmende Person");
  });
});

describe("nameVariants", () => {
  it("splits first and last name, without particles", () => {
    expect(nameVariants("Łucja Wiśniewska")).toEqual(["Łucja Wiśniewska", "Łucja", "Wiśniewska"]);
    expect(nameVariants("Anna von Berg")).toEqual(["Anna von Berg", "Anna", "Berg"]);
    expect(nameVariants("Søren")).toEqual(["Søren"]);
  });
});

describe("pseudonymise", () => {
  it("leaves no name of the people in the export", () => {
    const { terms, occurrences } = prepare([
      { text: "Jonas", label: "person" },
      { text: "Berlin", label: "location" },
    ]);
    const out = pseudonymise({ original, terms, accepted: occurrences, labels });
    for (const name of ["Søren", "Sørens", "Kühn", "Łucja", "Wiśniewska", "Jonas", "Zalando", "Berlin", "lucja"]) {
      expect(out, name).not.toContain(name);
    }
    expect(out).toContain("**Moderation** [00:00:03]");
    expect(out).toContain("**P07** [00:00:11]");
    expect(out).toContain("Hallo, ich bin [Moderation]. Danke, [P07], dass du da bist.");
    expect(out).toContain("[Moderation] Frage zuerst: Ich arbeite bei [Firma], mein Kollege [Person A] auch.");
    expect(out).toContain("Wie war [Ort]?");
    const meta = FrontMatter.parse(out);
    expect(meta.meta().title).toBe("Interview P07");
    expect(meta.meta().moderator).toBe("Moderation");
    expect(meta.meta().source).toBeNull();
    expect(meta.get(["pseudonymized"])).toBe(true);
    expect(meta.get(["transcription", "glossary"])).toEqual(["Checkout"]);
    expect(meta.pseudonyms()).toEqual([]);
  });

  it("leaves out work notes, which may name people (#72)", () => {
    const withNote = original.replace("Wie war", "Wie war <!-- Jonas fragen --> ");
    expect(withNote).toContain("<!--");
    const { terms, occurrences } = prepare();
    const out = pseudonymise({ original: withNote, terms, accepted: occurrences, labels });
    expect(out).not.toContain("<!--");
    expect(out).not.toContain("Jonas fragen");
  });

  it("drops the address, title and channel of a video (#19)", () => {
    const fromLink = original
      .replace("title: Interview mit Łucja Wiśniewska", "title: Talk about onboarding")
      .replace(
        "source: lucja-wisniewska.mp4",
        "source: https://www.youtube.com/watch?v=abc\nsource_title: Talk about onboarding\nsource_channel: Some Channel",
      );
    const { terms, occurrences } = prepare();
    const out = FrontMatter.parse(pseudonymise({ original: fromLink, terms, accepted: occurrences, labels }));
    expect(out.get(["source"])).toBeUndefined();
    expect(out.get(["source_title"])).toBeUndefined();
    expect(out.get(["source_channel"])).toBeUndefined();
    expect(out.meta().title).toBe("Interview P07");
  });

  it("keeps what was left out and never changes the original", () => {
    const copy = `${original}`;
    const { terms, occurrences } = prepare();
    const skipped = occurrences.find((o) => o.match === "Sørens")!;
    const out = pseudonymise({ original, terms, accepted: occurrences.filter((o) => o !== skipped), labels });
    expect(out).toContain("Sørens Frage");
    expect(original).toBe(copy);
  });

  it("ignores pronouns and lowercase words the model takes for people", () => {
    const { terms } = prepare([
      { text: "ich", label: "person" },
      { text: "Ich", label: "person" },
      { text: "du", label: "person" },
      { text: "berlin", label: "location" },
      { text: "Lufthansa", label: "organization" },
    ]);
    const fromModel = terms.filter((t) => t.source === "model").map((t) => t.label);
    expect(fromModel).toEqual(["Lufthansa"]);
  });

  it("does not touch the turn heads through occurrences", () => {
    const { occurrences, front } = prepare();
    for (const o of occurrences) expect(front.body.slice(o.start - 2, o.start)).not.toBe("**");
  });
});

describe("textsForModel", () => {
  it("drops heads and groups sentences", () => {
    const body = "**A** [00:00:01]\nEins. Zwei!\n\n**B** [00:00:02]\nDrei?";
    expect(textsForModel(body)).toEqual(["Eins. Zwei! Drei?"]);
    expect(textsForModel(body, 8)).toEqual(["Eins.", "Zwei!", "Drei?"]);
  });
});
