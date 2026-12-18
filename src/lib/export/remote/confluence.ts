// A transcript as a Confluence page (#76, #77): storage format (XHTML) with
// the details in a Page Properties macro, so a Page Properties Report can
// list every interview of a study, and labels to filter by (pure,
// unit-tested). The same for Cloud and Data Center.

import type { Field, FieldKey } from "./fields";
import type { Uncertain } from "./notion";
import type { Inline, Paragraph, Parts } from "./parts";

/** Atlassian's yellow highlight and subtle grey. */
const HIGHLIGHT = "rgb(255,240,179)";
const GREY = "rgb(107,119,140)";

/** Text for XML: entities, and no characters XML does not allow. */
export function escapeXml(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(piece: Inline, uncertain: Uncertain): string {
  const text = escapeXml(piece.text);
  switch (piece.kind) {
    case "uncertain":
      return uncertain === "highlight" ? `<span style="background-color: ${HIGHLIGHT};">${text}</span>` : text;
    case "mark":
    case "pause":
      return `<span style="color: ${GREY};">${text}</span>`;
    default:
      return text;
  }
}

const paragraph = (p: Paragraph, uncertain: Uncertain) => `<p>${p.map((x) => inline(x, uncertain)).join("").trim()}</p>`;

/** Labels of the rows in the page properties, e.g. "Studie". */
export type FieldLabels = Record<FieldKey, string>;

/** The value of a field in the properties table. */
function cell(field: Field): string {
  if (field.key === "pseudonymized") return field.bool ? "✓" : "–";
  // The label says minutes ("Dauer (Min.)"), as the Notion column does.
  if (field.key === "duration" && field.number !== undefined) return String(field.number);
  if (field.key === "recorded" && field.date) return `<time datetime="${escapeXml(field.date)}" />`;
  return escapeXml(field.text);
}

/** The page properties: every field but the title, which is the page title. */
export function propertiesMacro(fields: readonly Field[], labels: FieldLabels): string {
  const rows = fields
    .filter((f) => f.key !== "title")
    .map((f) => `<tr><th>${escapeXml(labels[f.key])}</th><td>${cell(f)}</td></tr>`)
    .join("");
  return (
    `<ac:structured-macro ac:name="details" ac:schema-version="1">` +
    `<ac:rich-text-body><table><tbody>${rows}</tbody></table></ac:rich-text-body>` +
    `</ac:structured-macro>`
  );
}

/** The page body: properties, then the turns. */
export function toStorage(parts: Parts, fields: readonly Field[], labels: FieldLabels, uncertain: Uncertain): string {
  const out = [propertiesMacro(fields, labels)];
  for (const p of parts.intro) out.push(paragraph(p, uncertain));
  for (const turn of parts.turns) {
    const time = `[${turn.time}]`;
    out.push(turn.speaker ? `<p><strong>${escapeXml(turn.speaker)}</strong> ${time}</p>` : `<p>${time}</p>`);
    for (const p of turn.paragraphs) out.push(paragraph(p, uncertain));
  }
  return out.join("");
}

/** A Confluence label: lower case, no spaces, none of `:;,.?&[]()#^*@!` and the like. */
export function label(text: string): string {
  return text
    .toLocaleLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 255);
}

/** Labels for the page: "interview" and the study, for reports and search. */
export function pageLabels(fields: readonly Field[]): string[] {
  const study = fields.find((f) => f.key === "study");
  const labels = ["interview", ...(study ? [label(study.text)] : [])];
  return [...new Set(labels.filter((l) => l !== ""))];
}
