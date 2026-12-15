// Turns of a saved transcript, read back from the Markdown body, so name
// detection (#34) and pseudonymisation (#12) also work in the editor.

import type { TurnText } from "./detect";

/** A turn head `**Name** [hh:mm:ss]` on its own line. */
export const HEAD = /^\*\*(.+?)\*\* \[(\d{2}):(\d{2}):(\d{2})\][ \t]*$/;

/** The name inside **…** as written by the export (asterisks escaped). */
export function unescapeName(name: string): string {
  return name.replace(/\\([\\*_[\]])/g, "$1");
}

export interface BodyTurn extends TurnText {
  /** Name in the turn head. */
  name: string;
}

/**
 * Turns with a head `**Name** [hh:mm:ss]`. The speaker number is the
 * position of the name in `names` (the front matter's speakers); heads with
 * other names are skipped.
 */
export function turnsFromBody(body: string, names: readonly string[]): BodyTurn[] {
  const turns: BodyTurn[] = [];
  let current: BodyTurn | null = null;
  for (const line of body.split(/\r?\n/)) {
    const head = HEAD.exec(line);
    if (head) {
      const name = unescapeName(head[1]);
      const speaker = names.indexOf(name);
      const start = Number(head[2]) * 3600 + Number(head[3]) * 60 + Number(head[4]);
      current = speaker === -1 ? null : { speaker, name, text: "", start };
      if (current) turns.push(current);
    } else if (current) {
      current.text = current.text ? `${current.text}\n${line}` : line;
    }
  }
  for (const turn of turns) turn.text = turn.text.trim();
  return turns;
}

/** "Person 3" (de and en): a name the user has not given yet. */
export function isPlaceholderName(name: string): boolean {
  return /^Person \d+$/.test(name.trim());
}
