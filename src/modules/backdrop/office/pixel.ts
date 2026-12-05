/** Pixel sprites from ASCII rows. `.` is transparent; other chars look up a palette slot. */

export type Palette = Readonly<Record<string, string>>;

export interface Sprite {
  readonly w: number;
  readonly h: number;
  /** RGBA as little-endian ABGR words (ImageData layout). 0 = transparent. */
  readonly px: Uint32Array;
  readonly rows: readonly string[];
}

/** Splits art text into rows: trims each line, drops blank lines. */
export function splitRows(art: string): string[] {
  return art
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa` to a little-endian ABGR word. */
export function colourWord(hex: string): number {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (h.length !== 6 && h.length !== 8) throw new Error(`bad colour ${hex}`);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function sprite(art: string | readonly string[], palette: Palette): Sprite {
  const rows = typeof art === "string" ? splitRows(art) : [...art];
  const w = rows[0]?.length ?? 0;
  const h = rows.length;
  const px = new Uint32Array(w * h);
  const cache = new Map<string, number>();
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`sprite row ${y} has width ${row.length}, expected ${w}`);
    for (let x = 0; x < w; x++) {
      const ch = row[x] ?? ".";
      if (ch === ".") continue;
      const hex = palette[ch];
      if (hex === undefined) throw new Error(`sprite: no palette slot '${ch}'`);
      let word = cache.get(hex);
      if (word === undefined) {
        word = colourWord(hex);
        cache.set(hex, word);
      }
      px[y * w + x] = word;
    }
  });
  return { w, h, px, rows };
}

/** Horizontal mirror of art rows. */
export function mirrorRows(rows: readonly string[]): string[] {
  return rows.map((r) => [...r].reverse().join(""));
}

/**
 * Overlays `top` rows on `base` rows of the same size: non-`.` cells win.
 * Used to layer outfit and hair overlays over a base body.
 */
export function overlayRows(base: readonly string[], top: readonly string[]): string[] {
  return base.map((row, y) => {
    const over = top[y];
    if (!over) return row;
    return [...row].map((c, x) => (over[x] && over[x] !== "." ? over[x] : c)).join("");
  });
}

/** Stacks row blocks vertically (all blocks must share a width). */
export function stackRows(...blocks: ReadonlyArray<readonly string[]>): string[] {
  return blocks.flatMap((b) => [...b]);
}

/**
 * Shears art for a sloped wall edge: column k moves down by floor(k / step).
 * The output is `rows.length + ceil(w / step)` tall, with the art bottom-aligned
 * to the edge line.
 */
export function shearRows(rows: readonly string[], step = 2): string[] {
  const w = rows[0]?.length ?? 0;
  const extra = Math.ceil(w / step);
  const out: string[][] = Array.from({ length: rows.length + extra }, () => Array<string>(w).fill("."));
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const dy = Math.floor(x / step);
      const line = out[y + dy];
      if (line) line[x] = row[x] ?? ".";
    }
  });
  return out.map((r) => r.join(""));
}

const bakeCache = new WeakMap<Sprite, Map<boolean, HTMLCanvasElement>>();

/** Bakes a sprite to an offscreen canvas (cached per sprite and flip). */
export function bake(s: Sprite, flip = false): HTMLCanvasElement {
  let byFlip = bakeCache.get(s);
  if (!byFlip) {
    byFlip = new Map();
    bakeCache.set(s, byFlip);
  }
  const hit = byFlip.get(flip);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = s.w;
  canvas.height = s.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  const img = ctx.createImageData(s.w, s.h);
  const words = new Uint32Array(img.data.buffer);
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const sx = flip ? s.w - 1 - x : x;
      words[y * s.w + x] = s.px[y * s.w + sx] ?? 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  byFlip.set(flip, canvas);
  return canvas;
}
