// Following the recording in the text (#98, pure, unit-tested): which turn
// is playing, and the pieces of the source view's backdrop with their marks.

/** The turn playing at `seconds`: the last one that started by then; null before the first. */
export function turnAt(turns: readonly { time: number }[], seconds: number): number | null {
  let found: number | null = null;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].time <= seconds) found = i;
    else break;
  }
  return found;
}

export interface Piece {
  text: string;
  /** The classes of every mark over this piece; "" for none. */
  cls: string;
}

/**
 * Cuts `text` where marks start and end. Marks may overlap, such as a
 * match within the turn playing: a piece gets the classes of all of them.
 * An empty mark (a caret) becomes an empty piece, so it can be measured.
 */
export function backdropPieces(text: string, ranges: readonly { from: number; to: number; cls: string }[]): Piece[] {
  const inside = ranges.filter((r) => r.from <= r.to && r.from >= 0 && r.to <= text.length);
  const valid = inside.filter((r) => r.from < r.to);
  const empty = inside.filter((r) => r.from === r.to);
  const cuts = [...new Set([0, text.length, ...inside.flatMap((r) => [r.from, r.to])])].sort((a, b) => a - b);
  const pieces: Piece[] = [];
  const covering = (from: number, to: number) =>
    valid
      .filter((r) => r.from <= from && to <= r.to)
      .map((r) => r.cls)
      .join(" ");
  for (let i = 0; i < cuts.length; i++) {
    const at = cuts[i];
    for (const r of empty.filter((e) => e.from === at)) pieces.push({ text: "", cls: r.cls });
    if (i + 1 >= cuts.length) break;
    const to = cuts[i + 1];
    const cls = covering(at, to);
    const last = pieces.at(-1);
    if (last && last.cls === cls && last.text !== "") last.text += text.slice(at, to);
    else pieces.push({ text: text.slice(at, to), cls });
  }
  return pieces.filter((p) => p.text !== "" || p.cls !== "");
}
