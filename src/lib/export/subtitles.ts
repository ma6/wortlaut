// SRT, WebVTT and plain text from cues (#15).

import { formatTimestamp } from "../format";
import { type Cue, type TurnBlock, wrap } from "./cues";

export type ExportFormat = "srt" | "vtt" | "txt";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["srt", "vtt", "txt"];

function clock(seconds: number, separator: "," | "."): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: readonly Cue[]): string {
  return cues
    .map((cue, i) => {
      const lines = wrap(cue.text);
      if (cue.speaker) lines[0] = `${cue.speaker}: ${lines[0]}`;
      return `${i + 1}\n${clock(cue.start, ",")} --> ${clock(cue.end, ",")}\n${lines.join("\n")}\n`;
    })
    .join("\n");
}

/** Voice tags carry the speaker on every cue of a turn. */
export function toVtt(cues: readonly Cue[]): string {
  let speaker: string | null = null;
  const body = cues.map((cue) => {
    speaker = cue.speaker ?? speaker;
    const lines = wrap(cue.text);
    const voice = speaker ? `<v ${speaker.replace(/[<>]/g, "")}>` : "";
    return `${clock(cue.start, ".")} --> ${clock(cue.end, ".")}\n${voice}${lines.join("\n")}\n`;
  });
  return `WEBVTT\n\n${body.join("\n")}`;
}

/** Plain text: "Name [hh:mm:ss]", then the text of the turn. */
export function toTxt(title: string, blocks: readonly TurnBlock[]): string {
  const turns = blocks.map((b) => {
    const head = b.speaker ? `${b.speaker} [${formatTimestamp(b.start)}]` : `[${formatTimestamp(b.start)}]`;
    return `${head}\n${b.text}\n`;
  });
  return `${title ? `${title}\n\n` : ""}${turns.join("\n")}`;
}

/** The path of an export next to the .md: same name, other extension. */
export function exportPath(mdPath: string, format: ExportFormat): string {
  return mdPath.replace(/\.md$/i, "") + `.${format}`;
}
