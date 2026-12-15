// Writing SRT, WebVTT and TXT next to a transcript (#15).

import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { t } from "../i18n/index.svelte";
import { cues, turnBlocks } from "./cues";
import { exportPath, toSrt, toTxt, toVtt, type ExportFormat } from "./subtitles";

export interface ExportSource {
  mdPath: string;
  /** The Markdown body, without front matter. */
  body: string;
  title: string;
  /** Length of the recording in seconds, for the end of the last turn. */
  duration: number | null;
  /** Exact ends of the turns, when the transcription is at hand. */
  ends?: readonly number[];
}

/** "ask" asks before replacing files, "never" leaves existing ones alone. */
export type Overwrite = "ask" | "never";

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Writes the formats; returns the paths written. Throws if writing fails. */
export async function writeExports(
  source: ExportSource,
  formats: readonly ExportFormat[],
  overwrite: Overwrite,
): Promise<string[]> {
  let targets = formats.map((format) => ({ format, path: exportPath(source.mdPath, format) }));
  const exists = await invoke<boolean[]>("files_exist", { paths: targets.map((x) => x.path) });
  const existing = targets.filter((_, i) => exists[i]);
  if (existing.length > 0) {
    const replace =
      overwrite === "ask" &&
      (await ask(t("exportFormats.overwrite", { names: existing.map((x) => fileName(x.path)).join(", ") }), {
        title: t("exportFormats.overwriteTitle"),
        kind: "warning",
        okLabel: t("exportFormats.overwriteConfirm"),
        cancelLabel: t("exportFormats.overwriteCancel"),
      }));
    if (!replace) targets = targets.filter((x) => !existing.includes(x));
  }

  const blocks = turnBlocks(source.body);
  const list = cues(blocks, source.duration, source.ends);
  const written: string[] = [];
  for (const { format, path } of targets) {
    const content = format === "srt" ? toSrt(list) : format === "vtt" ? toVtt(list) : toTxt(source.title, blocks);
    await invoke("write_export", { path, content });
    written.push(path);
  }
  return written;
}

export const exportedNames = (paths: readonly string[]) => paths.map(fileName).join(", ");
