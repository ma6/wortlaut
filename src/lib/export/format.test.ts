// The transcript format (#82): what the export writes must be in the list
// of fields (format.ts), with the right kind, and every field of the list
// must be described in docs/format.md. A new field without both fails here.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { FrontMatter } from "../document/frontmatter";
import { parseTranscript, toMerged } from "../import/transcripts";
import { DEFAULT_OPTIONS } from "../options";
import { pseudonymise, type Labels } from "../pseudonym/pseudonym";
import type { Merged, Transcript, Turn } from "../transcribe/types";
import { FORMAT_FIELDS, fieldsOf, hasKind } from "./format";
import { EMPTY_INTERVIEW } from "./interview";
import { FORMAT_VERSION, renderMarkdown, type ExportInput } from "./markdown";
import { defaultPeople, type Person } from "./people";

const turn = (speaker: number | null, start: number, text: string): Turn => ({
  speaker,
  start,
  end: start + 2,
  text,
  words: [],
});

const transcript: Transcript = { model: "large-v3-turbo", language: "de", durationSeconds: 2832, segments: [] };
const merged: Merged = {
  turns: [turn(0, 3, "Erzähl mal."), turn(1, 11, "Also meistens [lacht] die Wunschliste.")],
  speakers: [
    { speaker: 0, seconds: 845 },
    { speaker: 1, seconds: 1900 },
  ],
};
const people: Person[] = [
  { speaker: 0, name: "Søren Kühn", role: "moderator" },
  { speaker: 1, name: "Łucja Wiśniewska", role: "participant" },
];

function render(overrides: Partial<ExportInput> = {}): string {
  return renderMarkdown({
    transcript,
    merged,
    people,
    interview: EMPTY_INTERVIEW,
    options: DEFAULT_OPTIONS,
    sourcePath: "/Users/me/interview-p07.mp4",
    appVersion: "0.7.0",
    created: "2026-12-14T17:30:00+01:00",
    locale: "de",
    ...overrides,
  });
}

function imported(text: string): string {
  const parsed = parseTranscript(text)!;
  const { merged: m, names } = toMerged(parsed);
  return render({
    transcript: { model: "", language: "de", durationSeconds: parsed.durationSeconds ?? 0, segments: [] },
    merged: m,
    people: names.map((name, speaker) => ({ speaker, name, role: null })),
    sourcePath: "/Users/me/P07.txt",
    imported: { format: parsed.format, timing: parsed.timing, title: parsed.title },
  });
}

const labels: Labels = {
  roles: { moderator: "Moderation", participant: "Teilnehmende Person", observer: "Beobachtung" },
  person: (l) => `Person ${l}`,
  organization: "Organisation",
  location: "Ort",
  speaker: (n) => `Person ${n}`,
  title: (p) => (p ? `Interview ${p}` : "Interview"),
};

const segment = (start: number, end: number, language: string) => ({
  start,
  end,
  text: "",
  noSpeechProbability: 0,
  words: [],
  language,
});

/** One file for every way Wortlaut writes one. */
function examples(): Record<string, string> {
  const full = render({
    interview: { study: "Onboarding 2027", participant: "P07", moderator: "Søren Kühn", recorded: "2026-12-10" },
    options: { ...DEFAULT_OPTIONS, glossary: ["Checkout"], uncertainBelow: 0.5, pausesFrom: 3 },
    transcript: { ...transcript, removed: 2 },
    profile: "Onboarding 2027",
    profileId: "onboarding-2027",
  });
  // The editor adds own terms for pseudonymising.
  const edited = FrontMatter.parse(full);
  edited.setField("pseudonyms", [{ term: "Zalando", placeholder: "Firma" }]);
  const withTerms = edited.compose(edited.body);
  return {
    full,
    withTerms,
    unnamed: render({ people: defaultPeople(merged) }),
    plain: render({ merged: { turns: [turn(null, 0, "Hallo.")], speakers: [] }, people: [] }),
    link: render({
      sourcePath: "/cache/links/1/audio.m4a",
      link: { url: "https://www.youtube.com/watch?v=abc", title: "A talk", channel: "A channel" },
    }),
    mixed: render({
      transcript: { ...transcript, language: "en", segments: [segment(0, 10, "de"), segment(10, 40, "en")] },
      people: [
        { speaker: 0, name: "", role: "moderator", language: "de" },
        { speaker: 1, name: "", role: "observer", language: "en" },
      ],
      options: { ...DEFAULT_OPTIONS, mixedLanguages: true, mode: "smoothed" },
    }),
    meet: imported("Interview P07 - Transcript\n00:00:00\nAnna Muster: Hallo.\nBen Beispiel: Hallo.\n"),
    vtt: imported("WEBVTT\n\n00:00:01.000 --> 00:00:04.500\n<v Anna Muster>Hi Ben.</v>\n"),
    text: imported("Anna: Hallo.\nBen: Hallo zurück.\n"),
    pseudonymised: pseudonymise({ original: withTerms, terms: [], accepted: [], labels }),
  };
}

const front = (md: string) => parse(md.split(/^---$/m)[1], { version: "1.1" }) as Record<string, unknown>;
const byPath = new Map(FORMAT_FIELDS.map((f) => [f.path, f]));

describe("transcript format (#82)", () => {
  const files = examples();

  it.each(Object.entries(files))("writes only described fields of the right kind: %s", (_, md) => {
    for (const [path, value] of fieldsOf(front(md))) {
      const field = byPath.get(path);
      expect(field, `${path} is missing in src/lib/export/format.ts and docs/format.md`).toBeDefined();
      expect(hasKind(value, field!.kind), `${path}: ${JSON.stringify(value)} is not ${field!.kind}`).toBe(true);
      if (field!.values) expect(field!.values).toContain(String(value));
    }
  });

  it.each(Object.entries(files))("always writes the required fields: %s", (_, md) => {
    const paths = new Set(fieldsOf(front(md)).map(([path]) => path));
    for (const field of FORMAT_FIELDS.filter((f) => f.required)) expect(paths, field.path).toContain(field.path);
    expect((front(md).transcription as Record<string, unknown>).format).toBe(FORMAT_VERSION);
  });

  it("covers every kind of file it describes", () => {
    const written = new Set(Object.values(files).flatMap((md) => fieldsOf(front(md)).map(([path]) => path)));
    expect(FORMAT_FIELDS.map((f) => f.path).filter((path) => !written.has(path))).toEqual([]);
  });

  it("describes every field in docs/format.md", () => {
    const doc = readFileSync(new URL("../../../docs/format.md", import.meta.url), "utf8");
    const missing = FORMAT_FIELDS.filter((f) => !doc.includes(`\`${f.path}\``)).map((f) => f.path);
    expect(missing).toEqual([]);
    expect(doc).toContain(`format: ${FORMAT_VERSION}`);
  });

  it("keeps fields it does not know when the editor changes the file", () => {
    const md = files.full.replace(
      "transcription:\n",
      "x_tool:\n  score: 3 # from another tool\ntranscription:\n  x_note: kept\n",
    );
    const edited = FrontMatter.parse(md);
    edited.setTitle("Neu");
    const out = edited.compose(edited.body);
    expect(out).toContain("x_tool:\n  score: 3 # from another tool\n");
    expect((front(out).transcription as Record<string, unknown>).x_note).toBe("kept");
    expect(front(out).title).toBe("Neu");
  });
});
