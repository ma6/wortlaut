import { describe, expect, it } from "vitest";
import {
  applyReplacements,
  countInMarkdown,
  formatReplacements,
  parseReplacements,
  replaceInMarkdown,
  validReplacements,
  withReplacement,
} from "./replace";
import type { Transcript, Word } from "./types";

const w = (text: string, start: number, probability = 0.3): Word => ({ text, start, end: start + 0.4, probability });

function transcript(words: Word[]): Transcript {
  return {
    model: "small",
    language: "de",
    durationSeconds: 10,
    segments: [{ start: 0, end: 10, text: words.map((x) => x.text).join(" "), noSpeechProbability: 0, words }],
  };
}

describe("parseReplacements", () => {
  it("reads one rule per line with any arrow", () => {
    expect(parseReplacements("Kann Bann → Kanban\nJiras -> Jira\n  mirro=>Miro  \nkaputt\n")).toEqual([
      { from: "Kann Bann", to: "Kanban" },
      { from: "Jiras", to: "Jira" },
      { from: "mirro", to: "Miro" },
    ]);
  });

  it("keeps the last rule for the same wrong term and drops empty ones", () => {
    expect(parseReplacements("kann bann → A\nKann  Bann → Kanban\n → x\nx → x")).toEqual([
      { from: "Kann Bann", to: "Kanban" },
    ]);
  });

  it("writes rules back as text", () => {
    const rules = [{ from: "Kann Bann", to: "Kanban" }];
    expect(parseReplacements(formatReplacements(rules))).toEqual(rules);
  });
});

describe("withReplacement and validReplacements", () => {
  it("adds or replaces by the wrong term", () => {
    const rules = withReplacement([{ from: "Jiras", to: "Jira" }], { from: "kann bann,", to: "Kanban" });
    expect(rules).toEqual([
      { from: "Jiras", to: "Jira" },
      { from: "kann bann", to: "Kanban" },
    ]);
    expect(withReplacement(rules, { from: "JIRAS", to: "JIRA" }).map((r) => r.to)).toEqual(["Kanban", "JIRA"]);
  });

  it("drops broken entries from a file", () => {
    expect(validReplacements([{ from: "a", to: "b" }, { from: 1 }, null, "x", { from: "", to: "c" }])).toEqual([
      { from: "a", to: "b" },
    ]);
    expect(validReplacements("nope")).toBeNull();
  });
});

describe("applyReplacements", () => {
  it("replaces several words by one, keeps punctuation and makes it certain", () => {
    const t = transcript([w("Wir", 0, 0.9), w("nutzen", 1, 0.9), w("kann", 2), w("Bann,", 3), w("oder?", 4, 0.9)]);
    const result = applyReplacements(t, [{ from: "Kann Bann", to: "Kanban" }]);
    const words = result.segments[0].words;
    expect(words.map((x) => x.text)).toEqual(["Wir", "nutzen", "Kanban,", "oder?"]);
    expect(words[2]).toMatchObject({ start: 2, end: 3.4, probability: 1 });
    expect(result.segments[0].text).toBe("Wir nutzen Kanban, oder?");
  });

  it("does not match inside other words or across punctuation", () => {
    const t = transcript([w("Kann.", 0), w("Bann", 1), w("Bannkreis", 2)]);
    const result = applyReplacements(t, [
      { from: "Kann Bann", to: "Kanban" },
      { from: "Bann", to: "X" },
    ]);
    expect(result.segments[0].words.map((x) => x.text)).toEqual(["Kann.", "X", "Bannkreis"]);
  });

  it("leaves the transcript alone without rules", () => {
    const t = transcript([w("a", 0)]);
    expect(applyReplacements(t, [])).toBe(t);
  });
});

describe("replaceInMarkdown", () => {
  const body = [
    "**Kann Bann** [00:00:01]",
    "Wir nutzen ==Kann Bann== und ==kann bann,== auch kann bann.",
    "Kann Bannkreis bleibt.",
  ].join("\n");

  it("replaces marked and plain places, not in heads or inside words", () => {
    const { body: next, count } = replaceInMarkdown(body, "kann bann", "Kanban");
    expect(count).toBe(3);
    expect(next).toBe(
      ["**Kann Bann** [00:00:01]", "Wir nutzen Kanban und Kanban, auch Kanban.", "Kann Bannkreis bleibt."].join("\n"),
    );
  });

  it("counts the same places", () => {
    expect(countInMarkdown(body, "Kann Bann,")).toBe(3);
    expect(countInMarkdown(body, "Jira")).toBe(0);
  });

  it("changes nothing for an empty or equal rule", () => {
    expect(replaceInMarkdown(body, "", "x").count).toBe(0);
    expect(replaceInMarkdown(body, "Kann Bann", "Kann Bann").count).toBe(0);
  });
});
