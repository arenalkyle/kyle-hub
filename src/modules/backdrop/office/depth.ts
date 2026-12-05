// Iso depth ordering over footprints (pure: no canvas, so it is unit-tested).
// A draws before B when A lies entirely behind B along x or y. Items that are not ordered by that rule
// (or that would form a cycle) fall back to the old centre key `x + y`.
import type { HitTarget } from "./hit";

/** Floor footprint in tile units. */
export interface Footprint {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface DepthItem {
  fp: Footprint;
  /** Tie-break at equal depth: props (0) before characters (1). */
  pri: number;
}

const EPS = 1e-6;
const MARGIN = 0.5;
const centreKey = (f: Footprint): number => (f.minX + f.maxX + f.minY + f.maxY) / 2;

export const footprint = (x: number, y: number, w = 1, h = 1): Footprint => ({ minX: x, maxX: x + w, minY: y, maxY: y + h });

/** A small footprint around a point (characters). */
export const pointFootprint = (x: number, y: number, r = 0.2): Footprint => ({ minX: x - r, maxX: x + r, minY: y - r, maxY: y + r });

/** True when `a` must be drawn before `b`. Only items whose screen spans overlap are compared. */
function behind(a: Footprint, b: Footprint): boolean {
  const spanA = (a.maxX - a.minX + a.maxY - a.minY) / 2;
  const spanB = (b.maxX - b.minX + b.maxY - b.minY) / 2;
  const dA = (a.minX + a.maxX - a.minY - a.maxY) / 2;
  const dB = (b.minX + b.maxX - b.minY - b.maxY) / 2;
  if (Math.abs(dA - dB) >= spanA + spanB + MARGIN) return false; // no screen overlap (sprites are slightly wider than their diamond)
  return a.maxX <= b.minX + EPS || a.maxY <= b.minY + EPS;
}

/** Sorts items back to front: topological over `behind`, tie-broken by centre key then `pri`. Does not mutate the input. */
export function depthSort<T extends DepthItem>(items: readonly T[]): T[] {
  const n = items.length;
  const order = items
    .map((it, i) => ({ it, i, k: centreKey(it.fp) }))
    .sort((p, q) => p.k - q.k || p.it.pri - q.it.pri || p.i - q.i);
  const sorted = order.map((o) => o.it);
  const before: number[][] = Array.from({ length: n }, () => []); // before[j] = indices that must precede j
  const indeg = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const a = (sorted[i] as T).fp;
    for (let j = i + 1; j < n; j++) {
      const b = (sorted[j] as T).fp;
      // sorted by key, so a later item can still be "behind" an earlier one (a 2x1 desk vs its far-end prop)
      if (behind(a, b)) {
        (before[j] as number[]).push(i);
        indeg[j] = (indeg[j] as number) + 1;
      } else if (behind(b, a)) {
        (before[i] as number[]).push(j);
        indeg[i] = (indeg[i] as number) + 1;
      }
    }
  }
  const out: T[] = [];
  const done = new Array<boolean>(n).fill(false);
  const succ: number[][] = Array.from({ length: n }, () => []);
  for (let j = 0; j < n; j++) for (const i of before[j] as number[]) (succ[i] as number[]).push(j);
  let lo = 0;
  for (let placed = 0; placed < n; placed++) {
    while (lo < n && done[lo]) lo++;
    let pick = -1;
    for (let i = lo; i < n; i++) if (!done[i] && indeg[i] === 0) { pick = i; break; }
    if (pick < 0) pick = lo; // cycle: fall back to the lowest key
    done[pick] = true;
    out.push(sorted[pick] as T);
    for (const j of succ[pick] as number[]) indeg[j] = (indeg[j] as number) - 1;
  }
  return out;
}

/** One draw call of an entry; `id` names it for tests. */
export interface DrawStep<G, C> {
  id: string;
  draw(g: G, c: C): void;
  /** What a pointer over this step's sprites interacts with. Steps without one still occlude (hit-testing). */
  target?: HitTarget;
}

export interface DepthEntry<G, C> extends DepthItem {
  /** Anchor in base pixels, used for view culling. */
  sx: number;
  sy: number;
  steps: DrawStep<G, C>[];
}

/** Draw order of a set of entries as a flat step list (what the renderer executes). */
export function drawList<G, C>(entries: readonly DepthEntry<G, C>[]): DrawStep<G, C>[] {
  return depthSort(entries).flatMap((e) => e.steps);
}
