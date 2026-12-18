import { FrontMatter } from "../document/frontmatter";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { defaultPeople, speakers, type Person } from "./people";
import { renderMarkdown, type ExportInput } from "./markdown";
import { EMPTY_INTERVIEW } from "./interview";
import { DEFAULT_OPTIONS } from "../options";
import type { Merged, Transcript, Turn } from "../transcribe/types";
import { parseTranscript, toMerged } from "../import/transcripts";

function turn(speaker: number | null, start: number, text: string): Turn {
  return { speaker, start, end: start + 2, text, words: [] };
}

const transcript: Transcript = {
  model: "large-v3-turbo",
  language: "de",
  durationSeconds: 2832, // 00:47:12
  segments: [],
};

const merged: Merged = {
  turns: [
    turn(0, 3, "Erzähl mal, wie du deine Einkäufe planst."),
    turn(1, 11, "Also meistens ich geh dann in die Wunschliste."),
    turn(0, 20.4, "Und dann?"),
  ],
  speakers: [
    { speaker: 0, seconds: 845 },
    { speaker: 1, seconds: 1900 },
  ],
};

function input(people: Person[], overrides: Partial<ExportInput> = {}): ExportInput {
  return {
    transcript,
    merged,
    people,
    interview: EMPTY_INTERVIEW,
    options: DEFAULT_OPTIONS,
    sourcePath: "/Users/me/Interviews/interview-p07.mp4",
    appVersion: "0.1.0",
    created: "2026-12-14T17:30:00+01:00",
    locale: "de",
    ...overrides,
  };
}

describe("renderMarkdown", () => {
  it("names the video of a link: address, title and channel (#19)", () => {
    const md = renderMarkdown(
      input([], {
        sourcePath: "/cache/links/1/audio.m4a",
        link: { url: "https://www.youtube.com/watch?v=abc", title: "A talk", channel: "A channel" },
      }),
    );
    const front = FrontMatter.parse(md);
    expect(front.meta().title).toBe("A talk");
    expect(front.meta().source).toBe("https://www.youtube.com/watch?v=abc");
    expect(front.get(["source_title"])).toBe("A talk");
    expect(front.get(["source_channel"])).toBe("A channel");
    expect(md.indexOf("source:")).toBeLessThan(md.indexOf("source_title:"));
  });

  it("writes names, roles and speaking time", async () => {
    const people: Person[] = [
      { speaker: 0, name: "Søren Kühn", role: "moderator" },
      { speaker: 1, name: "Łucja Wiśniewska", role: "participant" },
    ];
    const interview = { study: "Onboarding 2027", participant: "P07", moderator: "Søren Kühn", recorded: "2026-12-10" };
    await expect(renderMarkdown(input(people, { interview }))).toMatchFileSnapshot("__snapshots__/named.md");
  });

  it("calls unnamed people Person n", async () => {
    await expect(renderMarkdown(input(defaultPeople(merged)))).toMatchFileSnapshot("__snapshots__/unnamed.md");
  });

  it("writes plain paragraphs without speaker separation", async () => {
    const plain: Merged = { turns: [turn(null, 0, "Hallo zusammen."), turn(null, 4.2, "Wir fangen an.")], speakers: [] };
    const md = renderMarkdown(input([], { merged: plain, transcript: { ...transcript, language: null } }));
    await expect(md).toMatchFileSnapshot("__snapshots__/plain.md");
  });

  it("keeps awkward names intact in YAML and bold text", () => {
    const people: Person[] = [
      { speaker: 0, name: 'Dr. "Q": #1 *Chef*', role: "moderator" },
      { speaker: 1, name: "no", role: null },
    ];
    const md = renderMarkdown(input(people));
    const front = parse(md.split("---\n")[1]);
    expect(front.speakers[0].name).toBe('Dr. "Q": #1 *Chef*');
    expect(front.speakers[1].name).toBe("no");
    expect(front.speakers[1].role).toBeUndefined();
    expect(front.duration).toBe("00:47:12");
    expect(md).toContain("**Dr. \"Q\": #1 \\*Chef\\*** [00:00:03]");
    expect(md.endsWith("Und dann?\n")).toBe(true);
  });
});

describe("imported transcripts (#18)", () => {
  const meet = `Interview P07 - Transcript
00:00:00
Anna Muster: Ähm, hallo Ben.
Ben Beispiel: Hallo.
00:05:00
Anna Muster: Weiter geht's.
Meeting ended after 00:07:31
`;

  function imported(text: string, sourcePath: string) {
    const parsed = parseTranscript(text)!;
    const { merged: m, names } = toMerged(parsed);
    const people: Person[] = names.map((name, speaker) => ({ speaker, name, role: null }));
    return renderMarkdown(
      input(people, {
        transcript: { model: "", language: "de", durationSeconds: parsed.durationSeconds ?? 0, segments: [] },
        merged: m,
        sourcePath,
        options: { ...DEFAULT_OPTIONS, mode: "smoothed" },
        imported: { format: parsed.format, timing: parsed.timing, title: parsed.title },
      }),
    );
  }

  it("notes where it came from and leaves out what is unknown", () => {
    const md = imported(meet, "/Users/me/Downloads/P07.txt");
    const front = parse(md.split("---")[1]);
    expect(front.title).toBe("Interview P07");
    expect(front.source).toBe("P07.txt");
    expect(front.duration).toBe("00:07:31");
    expect(front.speakers).toEqual([{ name: "Anna Muster" }, { name: "Ben Beispiel" }]);
    expect(front.transcription).toEqual({
      format: 1,
      imported_from: "google-meet",
      timing: "approximate",
      mode: "smoothed",
      app: "Wortlaut 0.1.0",
      created: "2026-12-14T17:30:00+01:00",
    });
    expect(md).toContain("**Anna Muster** [00:00:00]\nHallo Ben.\n");
    expect(md).toContain("**Anna Muster** [00:05:00]\nWeiter geht's.");
  });

  it("has no source when pasted and no duration when unknown", () => {
    const md = imported("Anna: Hallo.\nBen: Hi.\n", "");
    const front = parse(md.split("---")[1]);
    expect(front.source).toBeUndefined();
    expect(front.duration).toBeUndefined();
    expect(front.title).toBe("Transcript");
    expect(front.transcription.timing).toBe("none");
  });
});

describe("mixed languages (#27)", () => {
  const segment = (start: number, end: number, language: string) => ({
    start,
    end,
    text: "",
    noSpeechProbability: 0,
    words: [],
    language,
  });
  const mixed: Transcript = {
    ...transcript,
    language: "en",
    segments: [segment(0, 10, "de"), segment(10, 40, "en"), segment(40, 45, "de")],
  };
  const fillers: Merged = {
    turns: [turn(0, 0, "Ähm, wie war das?"), turn(1, 10, "Um, it was fine.")],
    speakers: merged.speakers,
  };
  const people: Person[] = [
    { speaker: 0, name: "", role: "moderator", language: "de" },
    { speaker: 1, name: "", role: "participant", language: "en" },
  ];

  it("lists the languages and each person's language", () => {
    const options = { ...DEFAULT_OPTIONS, mixedLanguages: true };
    const md = renderMarkdown(input(people, { transcript: mixed, merged: fillers, options }));
    const front = parse(md.split("---")[1]);
    expect(front.language).toBe("en");
    expect(front.languages).toEqual(["en", "de"]);
    expect(front.speakers.map((s: { language: string }) => s.language)).toEqual(["de", "en"]);
    expect(front.transcription.mixed_languages).toBe(true);
    expect(md.indexOf("\nlanguage:")).toBeLessThan(md.indexOf("\nlanguages:"));
  });

  it("leaves out the filler words of each person's language", () => {
    const options = { ...DEFAULT_OPTIONS, mode: "smoothed" as const, mixedLanguages: true };
    const md = renderMarkdown(input(people, { transcript: mixed, merged: fillers, options }));
    expect(md).toContain("\nWie war das?\n");
    expect(md).toContain("\nIt was fine.\n");
  });

  it("writes no language list for a single language", () => {
    const md = renderMarkdown(input(defaultPeople(merged)));
    const front = parse(md.split("---")[1]);
    expect(front.languages).toBeUndefined();
    expect(front.transcription.mixed_languages).toBeUndefined();
  });

  it("names the profile and its id, which the editor reads back (#64)", () => {
    const md = renderMarkdown(input(defaultPeople(merged), { profile: "Onboarding", profileId: "onboarding-2" }));
    const front = parse(md.split("---")[1]);
    expect(front.transcription.profile).toBe("Onboarding");
    expect(front.transcription.profile_id).toBe("onboarding-2");
    const meta = FrontMatter.parse(md).meta();
    expect(meta).toMatchObject({ profile: "Onboarding", profileId: "onboarding-2" });
  });

  it("counts the sentences made up in silence that were dropped (#73)", () => {
    const front = (t: Transcript) => parse(renderMarkdown(input(defaultPeople(merged), { transcript: t })).split("---")[1]);
    expect(front({ ...transcript, removed: 2 }).transcription.removed_phrases).toBe(2);
    expect(front(transcript).transcription.removed_phrases).toBeUndefined();
  });
});

describe("speakers", () => {
  it("merges people with the same name and adds up their time", () => {
    const people: Person[] = [
      { speaker: 0, name: "Anna", role: "moderator" },
      { speaker: 1, name: "Ben", role: "participant" },
      { speaker: 2, name: " Anna ", role: "observer" },
    ];
    const three: Merged = {
      turns: [],
      speakers: [
        { speaker: 0, seconds: 30 },
        { speaker: 1, seconds: 50 },
        { speaker: 2, seconds: 10 },
      ],
    };
    expect(speakers(people, three, 100, "de")).toEqual([
      { name: "Anna", role: "moderator", language: null, talkSeconds: 40, talkShare: 0.4 },
      { name: "Ben", role: "participant", language: null, talkSeconds: 50, talkShare: 0.5 },
    ]);
  });

  it("presets the first person as moderator", () => {
    expect(defaultPeople(merged).map((p) => p.role)).toEqual(["moderator", "participant"]);
  });

  it("leaves out filler words in smoothed mode and lists the glossary", () => {
    const fillers: Merged = { turns: [turn(0, 0, "Ähm, also ich hab, äh, keine Ahnung.")], speakers: merged.speakers };
    const options = { ...DEFAULT_OPTIONS, mode: "smoothed" as const, glossary: ["Checkout"] };
    const md = renderMarkdown(input(defaultPeople(fillers), { merged: fillers, options }));
    expect(md).toContain("\nAlso ich hab keine Ahnung.\n");
    const front = parse(md.split("---")[1]);
    expect(front.transcription.mode).toBe("smoothed");
    expect(front.transcription.glossary).toEqual(["Checkout"]);
    const verbatim = renderMarkdown(input(defaultPeople(fillers), { merged: fillers }));
    expect(verbatim).toContain("Ähm, also ich hab, äh, keine Ahnung.");
  });

  it("marks uncertain words and pauses from the words", async () => {
    const w = (text: string, start: number, end: number, probability = 0.9) => ({ text, start, end, probability });
    const aids: Merged = {
      turns: [
        { speaker: 0, start: 3, end: 6, text: "", words: [w("Erzähl", 3, 3.5), w("mal.", 3.5, 4), w("Und?", 4.2, 6, 0.3)] },
        {
          speaker: 1,
          start: 11,
          end: 20,
          text: "",
          words: [w("Also", 11, 12), w("die", 16.5, 17, 0.2), w("Wunschliste.", 17, 18, 0.4)],
        },
      ],
      speakers: merged.speakers,
    };
    const md = renderMarkdown(input(defaultPeople(aids), { merged: aids }));
    await expect(md).toMatchFileSnapshot("__snapshots__/aids.md");
    const off = { ...DEFAULT_OPTIONS, uncertainBelow: null, pausesFrom: null };
    const plainText = renderMarkdown(input(defaultPeople(aids), { merged: aids, options: off }));
    expect(plainText).toContain("\nAlso die Wunschliste.\n");
    expect(plainText).not.toContain("reading_aids");
  });
});
