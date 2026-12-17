// Inserting marks (#71) and notes (#72) into the text (pure, unit-tested):
// the spaces around them, so "Ja[lacht]genau" never happens.

/** `insert` with a space before or after where the neighbouring text needs one. */
export function spaced(before: string, after: string, insert: string): string {
  const lead = before !== "" && !/\s$/.test(before) ? " " : "";
  const trail = after !== "" && !/^[\s.,;:!?…)\]]/.test(after) ? " " : "";
  return `${lead}${insert}${trail}`;
}
