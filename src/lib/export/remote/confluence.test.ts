import { describe, expect, it } from "vitest";
import { escapeXml, label, pageLabels, toStorage, type FieldLabels } from "./confluence";
import type { Field } from "./fields";
import { transcriptParts } from "./parts";

const labels: FieldLabels = {
  title: "Titel",
  study: "Studie",
  participant: "ID der teilnehmenden Person",
  moderator: "Moderation",
  recorded: "Aufnahmedatum",
  duration: "Dauer",
  language: "Sprache",
  speakers: "Sprechende",
  pseudonymized: "Pseudonymisiert",
};

const fields: Field[] = [
  { key: "title", text: "Interview P07" },
  { key: "study", text: "Onboarding & Co. 2027" },
  { key: "recorded", text: "2026-12-14", date: "2026-12-14" },
  { key: "pseudonymized", text: "true", bool: true },
];

const body = [
  "**Søren** [00:00:00]",
  "Hallo, ich bin ==Søren== [Pause 4 s] <b> & [lacht].",
  "",
  "[00:00:10]",
  "Ohne Person. <!-- Notiz -->",
  "",
].join("\n");

describe("confluence storage format", () => {
  it("writes page properties and turns", () => {
    expect(toStorage(transcriptParts(body), fields, labels, "highlight")).toBe(
      [
        '<ac:structured-macro ac:name="details" ac:schema-version="1"><ac:rich-text-body><table><tbody>',
        "<tr><th>Studie</th><td>Onboarding &amp; Co. 2027</td></tr>",
        '<tr><th>Aufnahmedatum</th><td><time datetime="2026-12-14" /></td></tr>',
        "<tr><th>Pseudonymisiert</th><td>✓</td></tr>",
        "</tbody></table></ac:rich-text-body></ac:structured-macro>",
        "<p><strong>Søren</strong> [00:00:00]</p>",
        '<p>Hallo, ich bin <span style="background-color: rgb(255,240,179);">Søren</span> ',
        '<span style="color: rgb(107,119,140);">[Pause 4 s]</span> &lt;b&gt; &amp; ',
        '<span style="color: rgb(107,119,140);">[lacht]</span>.</p>',
        "<p>[00:00:10]</p>",
        "<p>Ohne Person.</p>",
      ].join(""),
    );
  });

  it("can drop the highlight and never sends notes", () => {
    const xml = toStorage(transcriptParts(body), fields, labels, "plain");
    expect(xml).toContain("ich bin Søren ");
    expect(xml).not.toContain("background-color");
    expect(xml).not.toContain("Notiz");
  });

  it("gives the duration in minutes, as the label says", () => {
    const xml = toStorage(transcriptParts(body), [{ key: "duration", text: "00:04:20", number: 4 }], labels, "plain");
    expect(xml).toContain("<tr><th>Dauer</th><td>4</td></tr>");
  });

  it("escapes XML", () => {
    expect(escapeXml('a<b>"c"&\u0007')).toBe("a&lt;b&gt;&quot;c&quot;&amp;");
  });

  it("makes labels Confluence accepts", () => {
    expect(label(" Onboarding & Co. 2027 ")).toBe("onboarding-co-2027");
    expect(label("Café: Öffnungszeiten")).toBe("café-öffnungszeiten");
    expect(pageLabels(fields)).toEqual(["interview", "onboarding-co-2027"]);
    expect(pageLabels([])).toEqual(["interview"]);
  });
});
