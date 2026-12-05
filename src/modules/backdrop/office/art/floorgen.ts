// Procedural floor tiles (32x16 diamonds) with 3 variants per material. Pure ASCII rows plus a palette each.
// Tile space: u runs from the top vertex to the right vertex (+x), v from the top vertex to the left vertex (+y).
import type { FloorMaterial } from "../../../../core/domain/office";
import type { Palette } from "../pixel";

export const FLOOR_VARIANTS = 3;
/** Rug edge flags: bit 0 = no rug at x-1 (u = 0 edge), 1 = y-1 (v = 0), 2 = x+1 (u = 1), 3 = y+1 (v = 1). */
export type RugEdges = number;

export interface FloorTileArt {
  rows: string[];
  pal: Palette;
}

const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b) ^ Math.imul(c + 13, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

type Painter = (u: number, v: number, x: number, y: number, variant: number) => string;

const WOOD_PAL: Palette = { a: "#d19c63", b: "#c9955a", e: "#d8a46c", d: "#a2703d", c: "#bd8850", h: "#e2b27c" };
const BOSS_PAL: Palette = { a: "#5b3a24", b: "#523320", e: "#654229", d: "#32200f", c: "#47301c", h: "#76502f" };
const CARPET_PAL: Palette = { a: "#566f93", b: "#4c6486", c: "#617ca3", d: "#445b7c" };
const TILE_PAL: Palette = { a: "#e6e9ec", b: "#d4d9de", d: "#a9b1b9", c: "#c2c8ce", h: "#f4f6f8" };
const RUG_PAL: Palette = { a: "#a03d3d", b: "#923333", c: "#ad4848", d: "#6e2222", e: "#e8d6a6", f: "#c49a4a" };

/** Planks along u: `bands` per tile, seams between bands, one staggered end joint per band. */
function planks(bands: number, bandKeys: readonly string[], seam: string, joint: string, grain: string, shine: string, seed: number): Painter {
  return (u, v, x, y, variant) => {
    const f = v * bands;
    const band = Math.min(bands - 1, Math.floor(f));
    if (f - band < 0.19 * (bands / 3)) return seam;
    const j = hash(variant, band, seed);
    const joinAt = 0.12 + j * 0.76;
    if (j > 0.35 && Math.abs(u - joinAt) < 0.035) return joint;
    const r = hash(x, y, seed + variant * 31);
    if (r > 0.94) return grain;
    if (r < 0.04) return shine;
    return bandKeys[(band + variant) % bandKeys.length] as string;
  };
}

const wood = planks(3, ["a", "b", "e"], "d", "d", "c", "h", 1);
const bossWood = planks(4, ["a", "b", "e"], "d", "d", "c", "h", 2);

const carpet: Painter = (_u, _v, x, y, variant) => {
  const r = hash(x, y, 5 + variant * 17);
  if (r > 0.9) return "c";
  if (r < 0.22) return "b";
  return "a";
};

const tile: Painter = (u, v, x, y, variant) => {
  const eu = Math.min(u, 1 - u), ev = Math.min(v, 1 - v);
  if (eu < 0.045 || ev < 0.09) return "d";
  const fu = (u * 2) % 1, fv = (v * 2) % 1;
  if (Math.min(fu, 1 - fu) < 0.045 || Math.min(fv, 1 - fv) < 0.09) return "c";
  const checker = (Math.floor(u * 2) + Math.floor(v * 2) + variant) % 2 === 0;
  if (variant === 2 && hash(x, y, 9) > 0.93) return "h";
  return checker ? "a" : "b";
};

function rug(edges: RugEdges): Painter {
  return (u, v, x, y, variant) => {
    const d = [edges & 1 ? u : 9, edges & 2 ? v : 9, edges & 4 ? 1 - u : 9, edges & 8 ? 1 - v : 9];
    const m = Math.min(...d);
    // border distances are in tile units; u and v steps are 2:1 on screen, so keep the band about 2 px
    if (m < 0.06) return "e";
    if (m < 0.12) return "d";
    if (m < 0.15) return "f";
    const r = hash(x, y, 21 + variant * 7);
    // diagonal weave
    if (((x >> 1) + y) % 4 === 0) return r > 0.8 ? "c" : "b";
    return r > 0.9 ? "c" : "a";
  };
}

const MATERIALS: Record<Exclude<FloorMaterial, "rug">, { paint: Painter; pal: Palette }> = {
  wood: { paint: wood, pal: WOOD_PAL },
  bossWood: { paint: bossWood, pal: BOSS_PAL },
  carpet: { paint: carpet, pal: CARPET_PAL },
  tile: { paint: tile, pal: TILE_PAL },
};

const cache = new Map<string, FloorTileArt>();

/** One 32x16 floor diamond for a material and variant (0..2); rugs take edge flags (default: all edges). */
export function floorTile(material: FloorMaterial, variant: number, rugEdges: RugEdges = 15): FloorTileArt {
  const key = `${material}:${variant}:${material === "rug" ? rugEdges : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const paint = material === "rug" ? rug(rugEdges) : MATERIALS[material].paint;
  const pal = material === "rug" ? RUG_PAL : MATERIALS[material].pal;
  const rows: string[] = [];
  for (let y = 0; y < 16; y++) {
    let row = "";
    for (let x = 0; x < 32; x++) {
      const px = (x + 0.5 - 16) / 16, py = (y + 0.5) / 8;
      const u = (px + py) / 2, v = (py - px) / 2;
      row += u < 0 || u > 1 || v < 0 || v > 1 ? "." : paint(u, v, x, y, variant);
    }
    rows.push(row);
  }
  const out = { rows, pal };
  cache.set(key, out);
  return out;
}
