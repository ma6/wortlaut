import { describe, expect, it } from "vitest";
import type { Field } from "./fields";
import { columnsFor, databaseSchema, escapeText, notionProperties, suggestMapping, toNotionMarkdown } from "./notion";
import { transcriptParts } from "./parts";

const body = [
  "**Søren** [00:00:00]",
  "Hallo, ich bin ==Søren== [Pause 4 s] und *moderiere* [lacht].",
  "",
  "**P_07** [00:00:10]",
  "- kein Listenpunkt <b>, 5 $ und \\[Firma\\] <!-- Notiz -->",
  "",
].join("\n");

describe("notion markdown", () => {
  it("writes heads, highlights and grey marks", () => {
    expect(toNotionMarkdown(transcriptParts(body), "highlight")).toEqual([
      [
        "**Søren** \\[00:00:00\\]",
        'Hallo, ich bin <span color="yellow_bg">Søren</span> <span color="gray">\\[Pause 4 s\\]</span> und moderiere <span color="gray">\\[lacht\\]</span>.',
        "**P\\_07** \\[00:00:10\\]",
        "\\- kein Listenpunkt \\<b\\>, 5 \\$ und \\[Firma\\]",
      ].join("\n\n"),
    ]);
  });

  it("can drop the highlight and never sends notes", () => {
    const [md] = toNotionMarkdown(transcriptParts(body), "plain");
    expect(md).toContain("ich bin Søren ");
    expect(md).not.toContain("yellow_bg");
    expect(md).not.toContain("Notiz");
  });

  it("sends long interviews in parts", () => {
    const turns = Array.from({ length: 200 }, (_, i) => `**P07** [00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}]\nSatz ${i}.\n`);
    const parts = toNotionMarkdown(transcriptParts(turns.join("\n")), "plain");
    expect(parts).toHaveLength(3);
    expect(parts[1].startsWith("**P07** \\[00:01:20\\]")).toBe(true);
    expect(parts.join("\n\n").split("\n\n")).toHaveLength(400);
    expect(toNotionMarkdown(transcriptParts(""), "plain")).toEqual([""]);
  });

  it("escapes what Notion would read as Markdown", () => {
    expect(escapeText("a*b_c [x] <y> ~z~ |")).toBe("a\\*b\\_c \\[x\\] \\<y\\> \\~z\\~ \\|");
  });
});

describe("notion columns", () => {
  const columns = [
    { name: "Name", type: "title" },
    { name: "Studie", type: "select" },
    { name: "Teilnehmende Person", type: "rich_text" },
    { name: "Datum", type: "date" },
    { name: "Dauer", type: "number" },
    { name: "Personen", type: "multi_select" },
    { name: "Pseudonymisiert", type: "checkbox" },
    { name: "Sprache", type: "people" },
  ];
  const fields: Field[] = [
    { key: "title", text: "Interview P07" },
    { key: "study", text: "Onboarding, 2027" },
    { key: "participant", text: "P07" },
    { key: "recorded", text: "2026-12-14", date: "2026-12-14" },
    { key: "duration", text: "00:47:12", number: 47 },
    { key: "speakers", text: "Moderation, P07", list: ["Moderation", "P07"] },
    { key: "pseudonymized", text: "true", bool: true },
  ];

  it("suggests columns by name and type", () => {
    expect(suggestMapping(columns)).toEqual({
      study: "Studie",
      participant: "Teilnehmende Person",
      recorded: "Datum",
      duration: "Dauer",
      speakers: "Personen",
      pseudonymized: "Pseudonymisiert",
    });
    // "Sprache" is a people column: it does not fit.
    expect(columnsFor("language", columns).map((c) => c.name)).toEqual(["Studie", "Teilnehmende Person", "Personen"]);
  });

  it("fills the mapped columns", () => {
    const { properties, missing } = notionProperties(fields, { ...suggestMapping(columns), moderator: "Weg" }, columns);
    expect(missing).toEqual(["Weg"]);
    expect(properties).toEqual({
      Name: { title: [{ type: "text", text: { content: "Interview P07" } }] },
      Studie: { select: { name: "Onboarding  2027" } },
      "Teilnehmende Person": { rich_text: [{ type: "text", text: { content: "P07" } }] },
      Datum: { date: { start: "2026-12-14" } },
      Dauer: { number: 47 },
      Personen: { multi_select: [{ name: "Moderation" }, { name: "P07" }] },
      Pseudonymisiert: { checkbox: true },
    });
  });
});

describe("a database wortlaut creates", () => {
  it("has a column of the right type for every detail", () => {
    const names = {
      title: "Name",
      study: "Studie",
      participant: "ID der teilnehmenden Person",
      moderator: "Moderation",
      recorded: "Aufnahmedatum",
      duration: "Dauer (Min.)",
      language: "Sprache",
      speakers: "Sprechende",
      pseudonymized: "Pseudonymisiert",
    };
    const { properties, mapping } = databaseSchema(names);
    expect(properties).toEqual({
      Name: { title: {} },
      Studie: { select: {} },
      "ID der teilnehmenden Person": { rich_text: {} },
      Moderation: { rich_text: {} },
      Aufnahmedatum: { date: {} },
      "Dauer (Min.)": { number: { format: "number" } },
      Sprache: { select: {} },
      Sprechende: { multi_select: {} },
      Pseudonymisiert: { checkbox: {} },
    });
    // The mapping fits the columns as Notion reports them back.
    const columns = Object.entries(properties).map(([name, p]) => ({ name, type: Object.keys(p as object)[0] }));
    expect(suggestMapping(columns)).toMatchObject({ study: "Studie", recorded: "Aufnahmedatum" });
    expect(notionProperties([{ key: "duration", text: "00:47:12", number: 47 }], mapping, columns).properties).toEqual({
      "Dauer (Min.)": { number: 47 },
    });
  });
});
