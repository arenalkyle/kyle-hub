// The grounds around the office: grass, a sidewalk along the two open (front) sides, a road on the right, a parking
// lot on the left, and trees, bushes, lamps, benches and parked cars. Ground tiles are 32x16 diamonds like the floor;
// props are kit art anchored at their footprint centre. Everything here is static, so the renderer bakes it once.
import type { Palette } from "../pixel";
import { Kit, shade, solid, type Style } from "./kit";
import type { SpriteArt } from "./furniture";

export type GroundKind = "grass" | "walk" | "road" | "lot";

export interface GroundTile {
  rows: string[];
  pal: Palette;
}

export type ExteriorKind = "tree" | "pine" | "bush" | "lamp" | "bench" | "car";

export interface ExteriorProp {
  kind: ExteriorKind;
  x: number;
  y: number;
  w: number;
  h: number;
  variant: number;
}

/** How far the grounds reach past the room, in tiles. */
export const EXT_TILES = 16;

const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul(a + 101, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b) ^ Math.imul(c + 13, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

/** Ground colour beyond the baked grounds (the canvas fill). */
export const GRASS_FILL = "#5d8c3e";

const GRASS_PAL: Palette = { a: "#6a9a45", b: "#62913f", c: "#76a84f", d: "#557f36", f: "#e8d86a", g: "#f2f0e6" };
const WALK_PAL: Palette = { a: "#c9c6bd", b: "#bfbcb2", d: "#9c998f", h: "#d8d5cc" };
const ROAD_PAL: Palette = { a: "#4a4d52", b: "#45484d", c: "#53565b", y: "#e8c34a", w: "#e9e9e4" };

type Painter = (u: number, v: number, px: number, py: number, tx: number, ty: number) => string;

const grass: Painter = (_u, _v, px, py, tx, ty) => {
  const r = hash(px + tx * 32, py + ty * 16, 3);
  if (r > 0.996) return hash(tx, ty, 5) > 0.5 ? "f" : "g"; // a few flowers
  if (r > 0.9) return "c";
  if (r < 0.12) return "d";
  return (tx + ty) % 2 === 0 ? "a" : "b";
};

/** Concrete slabs: a joint along each tile edge. */
const walk: Painter = (u, v, px, py, tx, ty) => {
  if (u < 0.05 || v < 0.09) return "d";
  const r = hash(px + tx * 32, py + ty * 16, 9);
  if (r > 0.97) return "h";
  return r < 0.1 ? "b" : "a";
};

/** Asphalt; `line` paints a dashed centre line along the tile's u = 0 edge, `stall` a parking-bay line on v = 0. */
function asphalt(line: "dash" | "stall" | undefined): Painter {
  return (u, v, px, py, tx, ty) => {
    if (line === "dash" && u < 0.07 && v > 0.2 && v < 0.75) return "y";
    if (line === "stall" && v < 0.08 && u > 0.08) return "w";
    const r = hash(px + tx * 32, py + ty * 16, 11);
    if (r > 0.93) return "c";
    return r < 0.2 ? "b" : "a";
  };
}

const groundCache = new Map<string, GroundTile>();

/** One ground diamond. `tx, ty` seed the texture so neighbouring tiles differ; `line` marks road paint. */
export function groundTile(kind: GroundKind, tx: number, ty: number, line?: "dash" | "stall"): GroundTile {
  const variant = Math.floor(hash(tx, ty, 1) * 4);
  const key = `${kind}:${variant}:${line ?? ""}`;
  const hit = groundCache.get(key);
  if (hit) return hit;
  const paint = kind === "grass" ? grass : kind === "walk" ? walk : asphalt(line);
  const pal = kind === "grass" ? GRASS_PAL : kind === "walk" ? WALK_PAL : ROAD_PAL;
  const rows: string[] = [];
  for (let y = 0; y < 16; y++) {
    let row = "";
    for (let x = 0; x < 32; x++) {
      const px = (x + 0.5 - 16) / 16, py = (y + 0.5) / 8;
      const u = (px + py) / 2, v = (py - px) / 2;
      row += u < 0 || u > 1 || v < 0 || v > 1 ? "." : paint(u, v, x, y, variant, variant * 3 + 1);
    }
    rows.push(row);
  }
  const out = { rows, pal };
  groundCache.set(key, out);
  return out;
}

/**
 * Ground kind of a tile outside a `w x h` room (undefined inside it). The front sides (x >= w, y >= h) get a
 * two-tile sidewalk; past the right sidewalk runs a four-lane-wide road; in front of the left sidewalk is a parking lot.
 */
export function groundAt(x: number, y: number, w: number, h: number): { kind: GroundKind; line?: "dash" | "stall" } | undefined {
  if (x >= 0 && y >= 0 && x < w && y < h) return undefined;
  const front = x >= w || y >= h;
  if (front && x < w + 2 && y < h + 2 && x >= -2 && y >= -2) return { kind: "walk" };
  if (x >= w + 2 && x < w + 6) return x === w + 4 && y % 3 !== 0 ? { kind: "road", line: "dash" } : { kind: "road" };
  if (x >= w + 6 && x < w + 8 && y < h + 8) return { kind: "walk" };
  if (y >= h + 2 && y < h + 8 && x >= 4 && x < w - 4) return { kind: "lot", ...(y === h + 2 || y === h + 5 ? { line: "stall" as const } : {}) };
  return { kind: "grass" };
}

/** The grounds' props, deterministic for a room size. Back props (x < 0 or y < 0) sit behind the walls. */
export function exteriorProps(w: number, h: number): ExteriorProp[] {
  const out: ExteriorProp[] = [];
  const add = (kind: ExteriorKind, x: number, y: number, pw = 1, ph = 1): void => {
    out.push({ kind, x, y, w: pw, h: ph, variant: Math.floor(hash(x, y, 17) * 4) });
  };
  // behind the back walls: two staggered rows of trees, so their crowns show over the walls
  for (let x = -2; x < w + 4; x += 4) {
    add(hash(x, 1, 2) > 0.3 ? "tree" : "pine", x, -3 - (x % 8 === 0 ? 0 : 1));
    if (hash(x, 2, 2) > 0.35) add("pine", x + 2, -7 - Math.floor(hash(x, 3, 2) * 3));
  }
  for (let y = 2; y < h + 2; y += 4) {
    add(hash(1, y, 2) > 0.3 ? "tree" : "pine", -3 - (y % 8 === 0 ? 0 : 1), y);
    if (hash(2, y, 2) > 0.35) add("pine", -7 - Math.floor(hash(3, y, 2) * 3), y + 2);
  }
  // street lamps on the sidewalks
  for (let y = 2; y < h; y += 7) add("lamp", w + 1, y);
  for (let x = 2; x < w; x += 7) add("lamp", x, h + 1);
  // parked cars along the far kerb of the road (nose along y) and in the lot's two rows of bays
  for (let y = 1; y < h + 4; y += 3) if (hash(w, y, 23) > 0.45) add("car", w + 5, y, 1, 2);
  for (const row of [h + 2, h + 5]) {
    for (let x = 5; x < w - 5; x += 1) if (hash(x, row, 29) > 0.68) add("car", x, row, 1, 2);
  }
  // benches and bushes along the left sidewalk, trees across the road and beyond the lot
  for (let x = 6; x < w - 6; x += 12) add("bench", x, h + 8);
  for (let x = 0; x < w + 6; x += 3) if (hash(x, h, 31) > 0.4) add("bush", x, h + 9);
  for (let y = -1; y < h + 8; y += 3) add(hash(w, y, 37) > 0.5 ? "tree" : "pine", w + 9 + Math.floor(hash(y, w, 37) * 3), y);
  for (let x = -1; x < w + 8; x += 4) add(hash(x, h, 41) > 0.5 ? "tree" : "pine", x, h + 11 + Math.floor(hash(h, x, 41) * 3));
  for (let y = h - 2; y < h + 8; y += 3) add("bush", -2, y);
  return out;
}

// ---------------------------------------------------------------- prop art

const PAD = 4;
function mk(w: number, h: number, zmax: number): Kit {
  const span = w + h;
  return new Kit(span * 16 + PAD * 2 + 16, span * 8 + zmax + PAD * 2 + 8, Math.round((span / 2) * 16) + PAD + 8, Math.round((span / 2) * 8) + zmax + PAD);
}
const lit = (hex: string): Style => ({ top: shade(hex, 1.12), front: shade(hex, 0.86), side: shade(hex, 0.66) });
const done = (k: Kit): SpriteArt => {
  k.outlineInside();
  return k.art();
};

function tree(variant: number): SpriteArt {
  const k = mk(1, 1, 72);
  k.prism(0, 0, 0.1, 0, 18, { top: "#6b4a2e", front: "#5a3d24", side: "#47301c" }, true);
  const greens = ["#4f9d58", "#5f9e3e", "#3f8f5a", "#6aa547"];
  const c = greens[variant % greens.length] as string;
  const st = (k2: number): Style => ({ top: shade(c, 1.15 * k2), front: shade(c, k2), side: shade(c, 0.72 * k2) });
  k.prism(0, 0, 0.62, 16, 36, st(0.9), true);
  k.prism(0.04, -0.04, 0.52, 34, 52, st(1), true);
  k.prism(0.06, -0.06, 0.34, 50, 62, st(1.08), true);
  for (const [u, v, z] of [[-0.3, 0.45, 28], [0.4, 0.3, 25], [0.1, 0.5, 44], [-0.2, 0.3, 56], [0.45, -0.1, 40]] as const) k.dot(u, v, z, shade(c, 1.4));
  return done(k);
}

function pine(variant: number): SpriteArt {
  const k = mk(1, 1, 80);
  k.prism(0, 0, 0.08, 0, 12, { top: "#5a3d24", front: "#4a3020", side: "#3a2418" }, true);
  const c = variant % 2 === 0 ? "#2f6b45" : "#36754a";
  const tiers: [number, number, number][] = [[0.55, 10, 28], [0.44, 26, 42], [0.33, 40, 54], [0.22, 52, 64], [0.1, 62, 70]];
  for (const [r, z0, z1] of tiers) k.prism(0, 0, r, z0, z1, { top: shade(c, 1.15), front: c, side: shade(c, 0.7) }, true);
  return done(k);
}

function bush(variant: number): SpriteArt {
  const k = mk(1, 1, 20);
  const c = variant % 2 === 0 ? "#4f8f3e" : "#5a9a48";
  k.prism(0, 0, 0.42, 0, 9, { top: shade(c, 1.1), front: c, side: shade(c, 0.7) }, true);
  k.prism(0.05, -0.05, 0.3, 9, 14, { top: shade(c, 1.2), front: shade(c, 1.05), side: shade(c, 0.78) }, true);
  if (variant % 3 === 0) for (const [u, v, z] of [[-0.2, 0.35, 7], [0.3, 0.2, 10], [0.05, 0.3, 13]] as const) k.dot(u, v, z, "#e07a8a");
  return done(k);
}

function lamp(): SpriteArt {
  const k = mk(1, 1, 46);
  const iron = "#2f3338";
  k.prism(0, 0, 0.1, 0, 3, { top: "#4a4f56", front: "#3a3e44", side: "#2a2d32" }, true);
  k.box(-0.03, 0.03, -0.03, 0.03, 3, 38, solid(iron), true);
  k.box(-0.11, 0.11, -0.11, 0.11, 38, 41, solid(iron), true);
  k.box(-0.08, 0.08, -0.08, 0.08, 35, 38, { top: "#fff3c4", front: "#ffe58a", side: "#e8c860" });
  return done(k);
}

function bench(): SpriteArt {
  const k = mk(2, 1, 20);
  const wood = "#9a6a3c", iron = "#2f3338";
  for (const u of [-0.8, 0.7]) k.box(u, u + 0.1, -0.2, 0.2, 0, 6, solid(iron), true);
  k.box(-0.9, 0.9, -0.22, 0.18, 6, 8, lit(wood), true);
  k.box(-0.9, 0.9, -0.26, -0.18, 8, 16, lit(shade(wood, 0.92)), true);
  return done(k);
}

/** A parked car on a 1 x 2 footprint, nose toward +v. */
function car(variant: number): SpriteArt {
  const k = mk(1, 2, 24);
  const paints = ["#b5483a", "#3f6fb5", "#d9d4c2", "#3a3e44", "#6d8b4a", "#e0a63a"];
  const body = paints[variant % paints.length] as string;
  const glass = "#2a3a4f";
  for (const [u, v] of [[-0.36, -0.6], [0.28, -0.6], [-0.36, 0.5], [0.28, 0.5]] as const) k.box(u, u + 0.08, v, v + 0.18, 0, 4, solid("#1b1d22"));
  k.box(-0.38, 0.38, -0.88, 0.88, 3, 10, lit(body), true);
  k.box(-0.32, 0.32, -0.5, 0.36, 10, 17, lit(shade(body, 0.95)), true);
  k.face(-0.28, 0.28, 0.36, 11, 16, glass);
  k.faceSide(-0.45, -0.05, 0.32, 11, 16, glass);
  k.faceSide(0.0, 0.32, 0.32, 11, 16, glass);
  k.face(-0.3, -0.18, 0.88, 6, 8, "#fff3c4");
  k.face(0.18, 0.3, 0.88, 6, 8, "#fff3c4");
  return done(k);
}

const artCache = new Map<string, SpriteArt>();

/** Kit art for an exterior prop (cached per kind and variant). */
export function exteriorArt(kind: ExteriorKind, variant: number): SpriteArt {
  const key = `${kind}:${variant}`;
  const hit = artCache.get(key);
  if (hit) return hit;
  const art = kind === "tree" ? tree(variant)
    : kind === "pine" ? pine(variant)
    : kind === "bush" ? bush(variant)
    : kind === "lamp" ? lamp()
    : kind === "bench" ? bench()
    : car(variant);
  artCache.set(key, art);
  return art;
}
