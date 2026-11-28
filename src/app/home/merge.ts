/**
 * Adds freshly loaded deck cards to the ones on screen. Anyone already swiped
 * (`gone`) never comes back, however late the response arrives, and nobody is
 * shown twice. `replace` drops the current cards (new college, stale photos).
 */
export function mergeCards<T extends { id: string }>(prev: T[], fresh: T[], gone: ReadonlySet<string>, replace: boolean): T[] {
  const base = (replace ? [] : prev).filter((c) => !gone.has(c.id));
  const seen = new Set(base.map((c) => c.id));
  return [...base, ...fresh.filter((c) => !gone.has(c.id) && !seen.has(c.id) && seen.add(c.id))];
}
