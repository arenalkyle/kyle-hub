// Name-tag placement: greedy vertical nudge so tags of crowded characters do not stack on top of each other.
// Pure (no canvas), unit-tested.

export interface TagBox {
  id: string;
  /** Top-left in base pixels at the default position. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Higher priority places first and keeps its spot (the character nearest the camera). */
  prio: number;
}

const GAP = 1;
const MAX_NUDGES = 3;

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

/**
 * Returns the vertical offset (<= 0, upward) for each tag id, or `null` to hide it when even the highest nudge collides.
 * Tags are placed in priority order, each one stepping up by its own height until it is free.
 */
export function placeTags(boxes: readonly TagBox[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const b of [...boxes].sort((p, q) => q.prio - p.prio || p.id.localeCompare(q.id))) {
    let result: number | null = null;
    for (let n = 0; n <= MAX_NUDGES; n++) {
      const dy = n === 0 ? 0 : -n * (b.h + GAP);
      const r = { x: b.x, y: b.y + dy, w: b.w, h: b.h };
      if (!placed.some((p) => overlaps(r, p))) {
        placed.push(r);
        result = dy;
        break;
      }
    }
    out.set(b.id, result);
  }
  return out;
}
