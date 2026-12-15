// Transcripts made elsewhere (#18): Google Meet, Zoom, Teams or plain
// "Name: text", also as exports from Google Docs. Pure and unit-tested;
// the import view turns the result into a Wortlaut transcript.

import type { Merged, Turn } from "../transcribe/types";

/** Files the import reads. .md only when it is not a Wortlaut transcript. */
export const TRANSCRIPT_EXTENSIONS = ["txt", "vtt", "md", "docx", "rtf"] as const;

export type ImportFormat = "vtt" | "google-meet" | "text";
/** exact: every turn has its time; approximate: times per section; none. */
export type Timing = "exact" | "approximate" | "none";

export interface ImportedTurn {
  /** As written in the file; null without names. */
  name: string | null;
  start: number | null;
  end: number | null;
  text: string;
}

export interface ParsedTranscript {
  format: ImportFormat;
  timing: Timing;
  title: string | null;
  durationSeconds: number | null;
  turns: ImportedTurn[];
}

// --- Times -------------------------------------------------------------------

const TIME = String.raw`(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)`;
/** A line with only a time, like "00:05:12", "[5:12]" or a Markdown heading of one. */
const TIME_LINE = new RegExp(String.raw`^[[(]?${TIME}[\])]?$`);
/** "Meeting ended after 00:45:12 👋", "Die Besprechung wurde nach 00:45:12 beendet". */
const END_LINE =
  /^(?:meeting ended|transcription ended|recording ended|die besprechung wurde|besprechung beendet|die transkription wurde|transkription beendet)\b/i;

/** "01:02:03", "2:03", "00:00:01.500" → seconds. */
export function parseTime(text: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m) return null;
  const [, h, min, s, frac] = m;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + (frac ? Number(`0.${frac}`) : 0);
}

// --- Names -------------------------------------------------------------------

/** Lower-case words that may be part of a name. */
const PARTICLES = new Set(["von", "van", "de", "der", "den", "du", "da", "di", "zu", "la", "le", "del", "dos", "y", "bin", "al"]);
/** Header lines that look like "Name: text" but are not people. */
const NOT_NAMES = /^(?:attendees|participants|teilnehmer\S*|teilnehmende|transcript|transkript|date|datum|title|titel|meeting|besprechung|note|notes|notiz|notizen|summary|zusammenfassung)$/i;

/** "Anna: text", optionally after a time: "[00:01:02] Anna: text". */
const SPEAKER_LINE = new RegExp(String.raw`^(?:[[(]?${TIME}[\])]?\s+)?([^:]{1,60}?)\s*:\s+(.*)$`);

export function looksLikeName(candidate: string): boolean {
  const name = candidate.trim();
  if (!name || name.length > 60 || NOT_NAMES.test(name)) return false;
  if (/https?|www\.|[?!;"“”„]/.test(name)) return false;
  const words = name.split(/\s+/);
  if (words.length > 5) return false;
  return words.every((word, i) => {
    if (/^[([]?\p{Lu}/u.test(word)) return true;
    if (/^\d+$/.test(word)) return i > 0;
    return i > 0 && PARTICLES.has(word);
  });
}

interface SpeakerMatch {
  time: number | null;
  name: string;
  text: string;
}

function speakerLine(line: string): SpeakerMatch | null {
  const m = SPEAKER_LINE.exec(line);
  if (!m || !looksLikeName(m[2])) return null;
  return { time: m[1] ? parseTime(m[1]) : null, name: m[2].trim(), text: m[3].trim() };
}

// --- Conversions of exports --------------------------------------------------

/** A Markdown export (e.g. from Google Docs) as plain text lines. */
export function markdownToText(md: string): string {
  return normaliseNewlines(md)
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s{0,3}>\s?/, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__)(.*?)\1/g, "$2")
        .replace(/\\$/, "")
        .replace(/\\([\\`*_{}[\]()#+\-.!:>|~])/g, "$1")
        .trimEnd(),
    )
    .join("\n");
}

/** Windows-1252 for \'80 to \'9f; the rest is Latin-1. */
const CP1252: Record<number, string> = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡", 0x88: "ˆ", 0x89: "‰",
  0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•",
  0x96: "–", 0x97: "—", 0x98: "˜", 0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

/** Groups whose content is not text. */
const RTF_SKIP = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "listtable", "listoverridetable", "rsidtbl", "generator", "xmlnstbl", "themedata", "datastore", "latentstyles"]);

/** An RTF export as plain text: paragraphs become lines. */
export function rtfToText(rtf: string): string {
  let out = "";
  // Per group: skipped, and how many fallback characters follow \uN.
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let pendingSkip = 0;
  let i = 0;
  const emit = (text: string) => {
    if (skip) return;
    if (pendingSkip > 0) {
      const dropped = Math.min(pendingSkip, text.length);
      pendingSkip -= dropped;
      text = text.slice(dropped);
    }
    out += text;
  };

  while (i < rtf.length) {
    const c = rtf[i];
    if (c === "{") {
      stack.push({ skip, uc });
      i++;
      // {\* …} and known header groups are skipped as a whole.
      const word = /^\\(\*|[a-z]+)/.exec(rtf.slice(i, i + 40));
      if (word && (word[1] === "*" || RTF_SKIP.has(word[1]))) skip = true;
      continue;
    }
    if (c === "}") {
      const top = stack.pop();
      if (top) ({ skip, uc } = top);
      i++;
      continue;
    }
    if (c === "\\") {
      const next = rtf[i + 1];
      if (next === "\\" || next === "{" || next === "}") {
        emit(next);
        i += 2;
        continue;
      }
      if (next === "'") {
        const code = parseInt(rtf.slice(i + 2, i + 4), 16);
        if (!Number.isNaN(code)) emit(CP1252[code] ?? String.fromCharCode(code));
        i += 4;
        continue;
      }
      if (next === "~") {
        emit("\u00a0");
        i += 2;
        continue;
      }
      if (next === "\n" || next === "\r") {
        emit("\n");
        i += 2;
        continue;
      }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
      if (!m) {
        i += 2;
        continue;
      }
      i += m[0].length;
      const [, word, arg] = m;
      if (word === "par" || word === "line" || word === "sect" || word === "page") {
        pendingSkip = 0;
        emit("\n");
      } else if (word === "tab") emit("\t");
      else if (word === "uc") uc = Number(arg ?? 1);
      else if (word === "u" && arg !== undefined) {
        const code = Number(arg) < 0 ? Number(arg) + 65536 : Number(arg);
        emit(String.fromCharCode(code));
        pendingSkip = uc;
      } else if (word === "emdash") emit("—");
      else if (word === "endash") emit("–");
      else if (word === "lquote") emit("‘");
      else if (word === "rquote") emit("’");
      else if (word === "ldblquote") emit("“");
      else if (word === "rdblquote") emit("”");
      else if (word === "bullet") emit("•");
      continue;
    }
    if (c === "\n" || c === "\r") {
      i++;
      continue;
    }
    emit(c);
    i++;
  }
  return out;
}

function normaliseNewlines(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

// --- WebVTT --------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: " ", quot: '"', apos: "'" };

function parseVtt(text: string): ParsedTranscript {
  const turns: ImportedTurn[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => line.includes("-->"));
    if (at < 0) continue;
    const [from, to] = lines[at].split("-->");
    const start = parseTime(from);
    const end = parseTime(to.trim().split(/\s+/)[0]);
    let raw = lines.slice(at + 1).join(" ").trim();
    if (!raw) continue;
    let name: string | null = null;
    const voice = /<v(?:\.[^\s>]*)?\s+([^>]+)>/.exec(raw);
    if (voice) name = voice[1].trim();
    raw = raw.replace(/<[^>]+>/g, "").replace(/&(\w+);/g, (m, e: string) => ENTITIES[e] ?? m).trim();
    if (!name) {
      const speaker = speakerLine(raw);
      if (speaker) {
        name = speaker.name;
        raw = speaker.text;
      }
    }
    const last = turns.at(-1);
    if (last && last.name === name && name !== null) {
      last.text = `${last.text} ${raw}`;
      last.end = end ?? last.end;
    } else {
      turns.push({ name, start, end, text: raw });
    }
  }
  const ends = turns.map((t) => t.end ?? t.start ?? 0);
  return {
    format: "vtt",
    timing: "exact",
    title: null,
    durationSeconds: ends.length > 0 ? Math.max(...ends) : null,
    turns,
  };
}

// --- Google Meet and plain text ----------------------------------------------

function parseLines(text: string): ParsedTranscript {
  const lines = text.split("\n").map((line) => line.trim());
  const timeLines = lines.filter((line) => TIME_LINE.test(line)).length;

  // In a longer transcript, a single word that comes up only once before a
  // colon is rather the start of a sentence ("Also: …") than a person.
  const counts = new Map<string, number>();
  let speakerLines = 0;
  for (const line of lines) {
    const s = speakerLine(line);
    if (s) {
      counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
      speakerLines++;
    }
  }
  const isSpeaker = (s: SpeakerMatch | null): s is SpeakerMatch =>
    s !== null && (speakerLines < 10 || /\s/.test(s.name) || (counts.get(s.name) ?? 0) > 1);

  const firstSpeaker = lines.findIndex((line) => isSpeaker(speakerLine(line)));
  const firstTime = lines.findIndex((line) => TIME_LINE.test(line));
  const bodyStart = [firstSpeaker, firstTime].filter((i) => i >= 0).reduce((a, b) => Math.min(a, b), lines.length);
  const header = lines.slice(0, bodyStart).filter((line) => line !== "");
  const meetTitle = header.find((line) => /\b(?:transcript|transkript)\b/i.test(line));
  const meet = timeLines > 0 || meetTitle !== undefined || lines.some((line) => END_LINE.test(line));

  let title: string | null = null;
  const titleLine = meetTitle ?? header[0];
  if (titleLine) {
    const cleaned = titleLine.replace(/\s*[-–—:]?\s*\b(?:transcript|transkript)\b\s*$/i, "").trim();
    title = cleaned && !/^(?:transcript|transkript)$/i.test(cleaned) ? cleaned : null;
  }

  const turns: ImportedTurn[] = [];
  let now: number | null = null;
  let durationSeconds: number | null = null;
  let paragraphBreak = true;
  let timedTurns = 0;

  // Without any names, paragraphs become turns.
  if (firstSpeaker < 0) {
    for (const line of lines.slice(meet ? bodyStart : 0)) {
      if (TIME_LINE.test(line)) {
        now = parseTime(TIME_LINE.exec(line)![1]);
        paragraphBreak = true;
        continue;
      }
      if (END_LINE.test(line)) {
        durationSeconds = endTime(line);
        continue;
      }
      if (!line) {
        paragraphBreak = true;
        continue;
      }
      const last = turns.at(-1);
      if (last && !paragraphBreak) last.text = `${last.text} ${line}`;
      else turns.push({ name: null, start: now, end: null, text: line });
      paragraphBreak = false;
    }
    return {
      format: meet ? "google-meet" : "text",
      timing: meet && timeLines > 0 ? "approximate" : "none",
      title: meet ? title : null,
      durationSeconds,
      turns,
    };
  }

  // Plain text keeps lines before the first person as a turn of its own.
  const start = meet ? bodyStart : 0;
  for (const line of lines.slice(start)) {
    const time = TIME_LINE.exec(line);
    if (time) {
      now = parseTime(time[1]);
      continue;
    }
    if (END_LINE.test(line)) {
      durationSeconds = endTime(line);
      continue;
    }
    if (!line) continue;
    const s = speakerLine(line);
    if (isSpeaker(s)) {
      if (s.time !== null) {
        now = s.time;
        timedTurns++;
      }
      turns.push({ name: s.name, start: now, end: null, text: s.text });
      continue;
    }
    const last = turns.at(-1);
    if (last) last.text = last.text ? `${last.text} ${line}` : line;
    else turns.push({ name: null, start: now, end: null, text: line });
  }

  const named = turns.filter((t) => t.name !== null).length;
  const timing: Timing =
    timedTurns > 0 && timedTurns === named ? "exact" : timedTurns > 0 || (meet && timeLines > 0) ? "approximate" : "none";
  return { format: meet ? "google-meet" : "text", timing, title: meet ? title : null, durationSeconds, turns };
}

function endTime(line: string): number | null {
  const m = new RegExp(TIME).exec(line);
  return m ? parseTime(m[1]) : null;
}

/** Recognises the format and reads the turns; null if there is no text at all. */
export function parseTranscript(input: string): ParsedTranscript | null {
  const text = normaliseNewlines(input);
  if (!text.trim()) return null;
  const parsed = /^WEBVTT\b/.test(text.trimStart()) ? parseVtt(text) : parseLines(text);
  parsed.turns = parsed.turns.filter((t) => t.text.trim() !== "");
  return parsed.turns.length > 0 ? parsed : null;
}

// --- Into Wortlaut's structures ------------------------------------------------

/**
 * Turns with speaker numbers in order of first appearance, and the names.
 * Speaking time only counts with exact times.
 */
export function toMerged(parsed: ParsedTranscript): { merged: Merged; names: string[] } {
  const names: string[] = [];
  const seconds: number[] = [];
  const turns: Turn[] = [];
  let previous = 0;
  for (const t of parsed.turns) {
    let speaker: number | null = null;
    if (t.name !== null) {
      speaker = names.indexOf(t.name);
      if (speaker < 0) {
        speaker = names.push(t.name) - 1;
        seconds.push(0);
      }
    }
    const start = t.start ?? previous;
    const end = Math.max(start, t.end ?? start);
    if (speaker !== null && parsed.timing === "exact") seconds[speaker] += end - start;
    turns.push({ speaker, start, end, text: t.text, words: [] });
    previous = start;
  }
  return {
    merged: { turns, speakers: names.map((_, speaker) => ({ speaker, seconds: seconds[speaker] })) },
    names,
  };
}

/** German or English, from common words; null when unclear. */
export function guessLanguage(text: string): "de" | "en" | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const de = new Set(["und", "der", "die", "das", "ich", "nicht", "ist", "wir", "mit", "auch", "ein", "eine", "zu", "es"]);
  const en = new Set(["the", "and", "is", "i", "not", "you", "to", "we", "with", "it", "that", "of", "a", "this"]);
  let d = 0;
  let e = 0;
  for (const w of words) {
    if (de.has(w)) d++;
    if (en.has(w)) e++;
  }
  if (d + e < 5) return null;
  return d > e * 1.5 ? "de" : e > d * 1.5 ? "en" : null;
}
