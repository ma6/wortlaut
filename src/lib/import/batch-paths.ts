// Where the batch (#16) saves a transcript, pure for tests.

import { fileStem } from "../export/markdown";

/** "/a/P07.m4a" → "/a/P07.md", or the same name in `folder`. */
export function batchTarget(recording: string, folder: string | null): string {
  if (folder === null) {
    const cut = Math.max(recording.lastIndexOf("/"), recording.lastIndexOf("\\"));
    return `${recording.slice(0, cut + 1)}${fileStem(recording)}.md`;
  }
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return `${folder.replace(/[\\/]+$/, "")}${sep}${fileStem(recording)}.md`;
}

/** "P07.md", then "P07 2.md", "P07 3.md" … the first not taken. */
export function candidates(path: string, count: number): string[] {
  const stem = path.replace(/\.md$/i, "");
  return Array.from({ length: count }, (_, i) => (i === 0 ? path : `${stem} ${i + 1}.md`));
}
