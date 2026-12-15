import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { speakerHeads } from "./speakers";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
    timestamp: { group: "inline", inline: true, atom: true },
  },
  marks: { strong: {} },
});

const strong = schema.marks.strong.create();
const head = (name: string) =>
  schema.node("paragraph", null, [schema.text(name, [strong]), schema.text(" "), schema.node("timestamp")]);

describe("speakerHeads", () => {
  it("finds the bold name before a timestamp, nothing in the running text", () => {
    const doc = schema.node("doc", null, [
      head("Person 1"),
      schema.node("paragraph", null, [schema.text("Ich bin "), schema.text("Person 1", [strong])]),
      schema.node("paragraph", null, [schema.text("Anna", [strong]), schema.text(" sagt")]),
      head("Søren"),
    ]);
    const heads = speakerHeads(doc);
    expect(heads.map((h) => h.name)).toEqual(["Person 1", "Søren"]);
    expect(doc.textBetween(heads[1].from, heads[1].to)).toBe("Søren");
  });
});
