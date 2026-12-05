export interface Tile {
  x: number;
  y: number;
}

const NEIGHBOURS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

const key = (t: Tile): string => `${t.x},${t.y}`;
const manhattan = (a: Tile, b: Tile): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/**
 * Deterministic 4-neighbour A* (Manhattan heuristic, fixed neighbour order,
 * first-inserted wins ties). Returns the tile list from `from` to `to`
 * inclusive, or null when unreachable. `from` and `to` are always passable.
 * `walkable` must bound the search (out-of-grid = false), or an unreachable goal never ends.
 */
export function findPath(
  from: Tile,
  to: Tile,
  walkable: (t: Tile) => boolean,
): Tile[] | null {
  const open: Tile[] = [from];
  const g = new Map<string, number>([[key(from), 0]]);
  const came = new Map<string, Tile>();
  const closed = new Set<string>();
  const ok = (t: Tile): boolean => walkable(t) || key(t) === key(to) || key(t) === key(from);

  while (open.length > 0) {
    let bestIndex = 0;
    let best = open[0];
    if (!best) return null;
    let bestF = Infinity;
    for (let i = 0; i < open.length; i++) {
      const t = open[i];
      if (!t) continue;
      const f = (g.get(key(t)) ?? 0) + manhattan(t, to);
      if (f < bestF) {
        bestF = f;
        bestIndex = i;
        best = t;
      }
    }
    open.splice(bestIndex, 1);
    const k = key(best);
    if (k === key(to)) {
      const out: Tile[] = [best];
      let cur = best;
      for (let prev = came.get(key(cur)); prev; prev = came.get(key(cur))) {
        out.push(prev);
        cur = prev;
      }
      return out.reverse();
    }
    closed.add(k);
    const base = g.get(k) ?? 0;
    for (const d of NEIGHBOURS) {
      const n: Tile = { x: best.x + d.x, y: best.y + d.y };
      const nk = key(n);
      if (closed.has(nk) || !ok(n)) continue;
      const ng = base + 1;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        came.set(nk, best);
        if (!open.some((o) => key(o) === nk)) open.push(n);
      }
    }
  }
  return null;
}
