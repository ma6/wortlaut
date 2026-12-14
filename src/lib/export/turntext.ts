// The text of one turn as written to the Markdown (pure, unit-tested):
// filler words out in smoothed mode (#10), uncertain words as ==word==
// and long pauses as [Pause 6 s] (#11).

import type { Mode } from "../options";
import { removeFillers, type Token } from "./fillers";

export interface TurnTextOptions {
  mode: Mode;
  /** Words below this probability are marked; null turns it off. */
  uncertainBelow: number | null;
  /** Gaps of at least this many seconds become [Pause n s]; null turns it off. */
  pausesFrom: number | null;
}

interface Indexed extends Token {
  index: number;
}

const LEADING = /^[\p{P}\p{S}]*/u;
const TRAILING = /[\p{P}\p{S}]*$/u;

/** "Ok," → ["", "Ok", ","]; a word of only punctuation has no core. */
function parts(text: string): [string, string, string] {
  const lead = LEADING.exec(text)?.[0] ?? "";
  const rest = text.slice(lead.length);
  const trail = TRAILING.exec(rest)?.[0] ?? "";
  return [lead, rest.slice(0, rest.length - trail.length), trail];
}

export function pauseLabel(seconds: number): string {
  return `[Pause ${Math.round(seconds)} s]`;
}

/**
 * @param previousEnd end of the turn before, so a pause at the change of
 *   speaker opens this turn; null for the first turn.
 */
export function renderTurnText(
  words: readonly Token[],
  options: TurnTextOptions,
  language: string | null,
  previousEnd: number | null,
): string {
  const tokens: Indexed[] = words.map((w, index) => ({ ...w, index }));

  // Gaps come from the words as spoken, before fillers are removed, so a
  // removed "ähm" does not turn into a pause.
  const gapBefore = tokens.map((t, i) => {
    const end = i === 0 ? previousEnd : tokens[i - 1].end;
    return t.start === undefined || end === undefined || end === null ? 0 : t.start - end;
  });

  const kept = options.mode === "smoothed" ? removeFillers(tokens, language) : tokens;

  const out: string[] = [];
  let open = false;
  let lastIndex = -1;
  const close = () => {
    if (open) out[out.length - 1] += "==";
    open = false;
  };

  for (const token of kept) {
    let gap = 0;
    for (let i = lastIndex + 1; i <= token.index; i++) gap = Math.max(gap, gapBefore[i]);
    lastIndex = token.index;

    if (options.pausesFrom !== null && gap >= options.pausesFrom) {
      close();
      out.push(pauseLabel(gap));
    }

    const [lead, core, trail] = parts(token.text);
    const uncertain =
      options.uncertainBelow !== null &&
      token.probability !== undefined &&
      token.probability < options.uncertainBelow &&
      core !== "" &&
      !core.includes("=");

    if (!uncertain) {
      close();
      out.push(token.text);
      continue;
    }
    if (open && lead === "") {
      out[out.length - 1] += ` ${core}`;
    } else {
      close();
      out.push(`${lead}==${core}`);
      open = true;
    }
    if (trail) {
      out[out.length - 1] += `==${trail}`;
      open = false;
    }
  }
  close();
  return out.join(" ").trim();
}
