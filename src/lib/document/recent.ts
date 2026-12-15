// The list of transcripts in the sidebar (#24, #48). It never moves on its
// own: new paths come in on top, known ones stay where they are, and only
// the user reorders it.

/** A new path on top; a known one keeps its place. At most `max` entries. */
export function withAdded(list: readonly string[], path: string, max: number): string[] {
  if (list.includes(path)) return [...list];
  return [path, ...list].slice(0, max);
}

/** `old` becomes `path` at the same place (save as, saved again). */
export function withReplaced(list: readonly string[], old: string, path: string, max: number): string[] {
  if (!list.includes(old)) return withAdded(list, path, max);
  return list.filter((p) => p !== path || p === old).map((p) => (p === old ? path : p));
}

/** Moves `path` to `index` (counted in the list without it). */
export function withMoved(list: readonly string[], path: string, index: number): string[] {
  const from = list.indexOf(path);
  if (from === -1) return [...list];
  const rest = list.filter((p) => p !== path);
  const to = Math.max(0, Math.min(index, rest.length));
  rest.splice(to, 0, path);
  return rest;
}
