// Hit-testing over the drawn sprites (pure: no canvas, so it is unit-tested).
// The renderer records every sprite it draws (in draw order) while a frame runs; picking walks that list
// from the top, so the front-most sprite whose pixel under the pointer is opaque wins and transparent
// pixels fall through to whatever is behind.

import type { Sprite } from "./pixel";

/** What a pointer can interact with. Sprites without a target still occlude what is behind them. */
export interface HitTarget {
  kind: "character" | "prop";
  /** Stable id: the character key, or `<kind>@<x>,<y>` for props. */
  id: string;
  /** Tooltip text. */
  label: string;
  /** Props: the furniture kind (`arcade`, `vending`, ...). Characters: `worker`, `intern`, `visitor` or `boss`. */
  type: string;
  /** Second tooltip line (characters: state and ticket). */
  detail?: string;
  /** Characters: the session whose terminal tile a click focuses (an intern's parent). Absent for visitors and the boss. */
  ref?: string;
  /** Ping-pong tables: index into the layout's tables. */
  table?: number;
}

/** One drawn sprite: top-left in base pixels, mirrored or not. */
export interface HitRect {
  target: HitTarget | undefined;
  sprite: Sprite;
  x: number;
  y: number;
  flip: boolean;
}

const opaque = (px: number): boolean => px >>> 24 !== 0;

/** True when the sprite pixel under base point (bx, by) is not transparent. */
export function hitsRect(r: HitRect, bx: number, by: number): boolean {
  const lx = Math.floor(bx - r.x);
  const ly = Math.floor(by - r.y);
  const { w, h, px } = r.sprite;
  if (lx < 0 || ly < 0 || lx >= w || ly >= h) return false;
  const sx = r.flip ? w - 1 - lx : lx;
  return opaque(px[ly * w + sx] ?? 0);
}

/** The front-most opaque sprite at (bx, by); `rects` is in draw order (back to front). A blocker (no target) hides what is behind it. */
export function pickRect(rects: readonly HitRect[], bx: number, by: number): HitRect | undefined {
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i] as HitRect;
    if (hitsRect(r, bx, by)) return r.target ? r : undefined;
  }
  return undefined;
}

/** Bounding box (base pixels) of every drawn sprite of a target; undefined when it is not on screen. */
export function targetBounds(rects: readonly HitRect[], id: string): { x0: number; y0: number; x1: number; y1: number } | undefined {
  let b: { x0: number; y0: number; x1: number; y1: number } | undefined;
  for (const r of rects) {
    if (r.target?.id !== id) continue;
    const x1 = r.x + r.sprite.w, y1 = r.y + r.sprite.h;
    b = b ? { x0: Math.min(b.x0, r.x), y0: Math.min(b.y0, r.y), x1: Math.max(b.x1, x1), y1: Math.max(b.y1, y1) } : { x0: r.x, y0: r.y, x1, y1 };
  }
  return b;
}

/**
 * A (w+2) x (h+2) pixel buffer holding a 1 px ring (in `word`) around the opaque pixels of `s`:
 * every transparent pixel with an opaque 4-neighbour. The sprite sits at offset (1, 1).
 */
export function outlineSprite(s: Sprite, word: number): Sprite {
  const w = s.w + 2, h = s.h + 2;
  const px = new Uint32Array(w * h);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < s.w && y < s.h && opaque(s.px[y * s.w + x] ?? 0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x - 1, sy = y - 1;
      if (solid(sx, sy)) continue;
      if (solid(sx - 1, sy) || solid(sx + 1, sy) || solid(sx, sy - 1) || solid(sx, sy + 1)) px[y * w + x] = word;
    }
  }
  return { w, h, px, rows: [] };
}
