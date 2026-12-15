import { describe, expect, it } from "vitest";
import { FrontMatter, splitDocument } from "./frontmatter";
import named from "../export/__snapshots__/named.md?raw";
import plain from "../export/__snapshots__/plain.md?raw";

describe("splitDocument", () => {
  it("splits and joins without changing a byte", () => {
    for (const text of [named, plain, "Nur Text\n", "---\n---\nleer\n", "---\ntitle: x\n---"]) {
      const s = splitDocument(text);
      expect(s.head + s.body).toBe(text);
    }
  });

  it("only treats a block at the very start as front matter", () => {
    expect(splitDocument("Text\n---\na: 1\n---\n").head).toBe("");
  });
});

describe("FrontMatter", () => {
  it("writes back the original text when nothing changed", () => {
    const fm = FrontMatter.parse(named);
    fm.meta();
    fm.setTitle(fm.meta().title);
    expect(fm.compose(fm.body)).toBe(named);
  });

  it("reads the facts the editor shows", () => {
    const meta = FrontMatter.parse(named).meta();
    expect(meta.title).toBeTruthy();
    expect(meta.speakers.length).toBeGreaterThan(0);
    expect(meta.speakers[0].talkTime).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(meta.pseudonymized).toBe(false);
  });

  it("knows a pseudonymised copy", () => {
    const text = ["---", "title: P07", "pseudonymized: true", "---", "", "Text", ""].join("\n");
    expect(FrontMatter.parse(text).meta().pseudonymized).toBe(true);
  });

  it("keeps comments, order, unknown keys and quoting when changing a value", () => {
    const text = [
      "---",
      "# from the study plan",
      "title: P07",
      "study: Onboarding 2027",
      'duration: "00:47:12"',
      "speakers:",
      "  - name: Søren Kühn",
      "    role: moderator",
      '    talk_time: "00:14:05"',
      "    talk_share: 0.3",
      "custom: { keep: yes }",
      "---",
      "",
      "Text",
      "",
    ].join("\n");
    const fm = FrontMatter.parse(text);
    fm.setTitle("P07: Onboarding");
    const out = fm.compose(fm.body);
    expect(out).toContain("# from the study plan\n");
    expect(out).toContain('title: "P07: Onboarding"\n');
    expect(out).toContain('duration: "00:47:12"\n');
    expect(out).toContain("custom:");
    expect(out.indexOf("study:")).toBeLessThan(out.indexOf("duration:"));
    expect(out.endsWith("---\n\nText\n")).toBe(true);
  });

  it("renames a person and merges two people with the same name", () => {
    const text = [
      "---",
      "speakers:",
      "  - name: Person 1",
      "    role: moderator",
      '    talk_time: "00:01:00"',
      "    talk_share: 0.2",
      "  - name: Person 2",
      "    role: participant",
      '    talk_time: "00:03:00"',
      "    talk_share: 0.6",
      "  - name: Person 3",
      '    talk_time: "00:00:30"',
      "    talk_share: 0.1",
      "---",
      "",
    ].join("\n");
    const fm = FrontMatter.parse(text);
    fm.renameSpeaker(0, "Søren Kühn");
    expect(fm.meta().speakers[0].name).toBe("Søren Kühn");

    fm.renameSpeaker(2, "Łucja Wiśniewska");
    fm.renameSpeaker(1, "Łucja Wiśniewska");
    const speakers = fm.meta().speakers;
    expect(speakers).toHaveLength(2);
    expect(speakers[1]).toEqual({
      name: "Łucja Wiśniewska",
      role: "participant",
      talkTime: "00:03:30",
      talkShare: 0.7,
    });
  });

  it("removes the role key when the role is cleared", () => {
    const fm = FrontMatter.parse(named);
    fm.setRole(0, null);
    expect(fm.meta().speakers[0].role).toBeNull();
    expect(fm.compose(fm.body)).not.toBe(named);
  });

  it("inserts interview details where the export puts them", () => {
    const text = ["---", "title: P07", "custom: bleibt", "duration: \"00:47:12\"", "---", "", "Text", ""].join("\n");
    const fm = FrontMatter.parse(text);
    fm.setField("recorded", "2026-12-10");
    fm.setField("study", "Onboarding 2027");
    expect(fm.compose(fm.body)).toBe(
      [
        "---",
        "title: P07",
        "custom: bleibt",
        "study: Onboarding 2027",
        'recorded: "2026-12-10"',
        'duration: "00:47:12"',
        "---",
        "",
        "Text",
        "",
      ].join("\n"),
    );
    const meta = fm.meta();
    expect(meta.study).toBe("Onboarding 2027");
    expect(meta.recorded).toBe("2026-12-10");
  });

  it("changes and removes interview details", () => {
    const text = ["---", "title: P07", "participant: P07", "recorded: 2026-12-10", "---", "Text", ""].join("\n");
    const fm = FrontMatter.parse(text);
    expect(fm.meta().recorded).toBe("2026-12-10");
    fm.setField("participant", "P08");
    fm.setField("recorded", "  ");
    expect(fm.compose(fm.body)).toBe(["---", "title: P07", "participant: P08", "---", "Text", ""].join("\n"));
  });

  it("adds front matter to a file without one", () => {
    const fm = FrontMatter.parse("Nur Text\n");
    fm.setField("study", "S");
    expect(fm.compose(fm.body)).toBe("---\nstudy: S\n---\nNur Text\n");
  });
});
