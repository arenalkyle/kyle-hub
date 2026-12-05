// Worker desks drawn from iso boxes instead of hand-typed rows, so variants stay cheap.
// Output uses FURN_PAL slots. Footprint: 2 tiles along x, 1 along y; the seat is on the +y side.
import type { SpriteArt } from "./furniture";

/** Floor point (u, v in tiles from the footprint centre, z in px up) to sprite pixels. */
interface Pt { x: number; y: number }
type Grid = string[][];

const W = 64;
const H = 80;
const AX = 32;
const AY = 60;

const proj = (u: number, v: number, z: number): Pt => ({ x: AX + (u - v) * 16, y: AY + (u + v) * 8 - z });

function inside(poly: readonly Pt[], px: number, py: number): boolean {
  let pos = false, neg = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Pt;
    const b = poly[(i + 1) % poly.length] as Pt;
    const c = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (c > 1e-6) pos = true;
    else if (c < -1e-6) neg = true;
    if (pos && neg) return false;
  }
  return true;
}

function fill(g: Grid, poly: readonly Pt[], ch: string, mask?: boolean[]): void {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(W - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!inside(poly, x + 0.5, y + 0.5)) continue;
    (g[y] as string[])[x] = ch;
    if (mask) mask[y * W + x] = true;
  }
}

interface BoxStyle { top: string; front: string; side: string; outline?: boolean }

/** Axis-aligned box: draws the three faces the camera sees (top, +v front, +u side). */
function box(g: Grid, u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, s: BoxStyle): void {
  const mask = s.outline ? new Array<boolean>(W * H).fill(false) : undefined;
  fill(g, [proj(u0, v1, z1), proj(u1, v1, z1), proj(u1, v1, z0), proj(u0, v1, z0)], s.front, mask);
  fill(g, [proj(u1, v0, z1), proj(u1, v1, z1), proj(u1, v1, z0), proj(u1, v0, z0)], s.side, mask);
  fill(g, [proj(u0, v0, z1), proj(u1, v0, z1), proj(u1, v1, z1), proj(u0, v1, z1)], s.top, mask);
  if (mask) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !mask[(y + (dy ?? 0)) * W + x + (dx ?? 0)]);
      if (edge) (g[y] as string[])[x] = "o";
    }
  }
}

/** Flat quad on the +v plane (screen contents, drawer fronts). */
function face(g: Grid, u0: number, u1: number, v: number, z0: number, z1: number, ch: string): void {
  fill(g, [proj(u0, v, z1), proj(u1, v, z1), proj(u1, v, z0), proj(u0, v, z0)], ch);
}

/** One-pixel line on the +v plane from u0 to u1 at height z. */
function line(g: Grid, u0: number, u1: number, v: number, z: number, ch: string): void {
  face(g, u0, u1, v, z, z + 1, ch);
}

export type ScreenState = "a" | "b" | "off";

const WOOD = { top: "a", front: "b", side: "c" } as const;
const METAL = { top: "T", front: "U", side: "V" } as const;

/** Decoration at the left end of the desk, by variant. */
function leftProp(g: Grid, variant: number): void {
  switch (variant % 3) {
    case 0: // potted plant
      box(g, -0.86, -0.66, -0.36, -0.18, 18, 23, { top: "p", front: "R", side: "p" });
      box(g, -0.92, -0.6, -0.42, -0.12, 23, 26, { top: "f", front: "F", side: "F" });
      box(g, -0.84, -0.68, -0.34, -0.2, 26, 30, { top: "f", front: "F", side: "F" });
      break;
    case 1: // paper stack
      box(g, -0.88, -0.55, -0.1, 0.22, 18, 20, { top: "J", front: "H", side: "G" });
      box(g, -0.84, -0.58, -0.06, 0.18, 20, 21, { top: "J", front: "H", side: "G" });
      break;
    default: // desk lamp
      box(g, -0.86, -0.72, -0.36, -0.24, 18, 19, METAL);
      box(g, -0.81, -0.77, -0.32, -0.28, 19, 29, METAL);
      box(g, -0.88, -0.64, -0.38, -0.2, 28, 32, { top: "K", front: "k", side: "k" });
  }
}

const MUGS = [
  { top: "v", front: "r", side: "p" },
  { top: "v", front: "I", side: "Q" },
  { top: "v", front: "w", side: "H" },
] as const;

function deskRows(variant: number, screen: ScreenState): string[][] {
  const g: Grid = Array.from({ length: H }, () => new Array<string>(W).fill("."));
  // legs at the back left and front left; the right end stands on a drawer pedestal
  box(g, -0.92, -0.82, -0.42, -0.32, 0, 15, METAL);
  box(g, -0.92, -0.82, 0.32, 0.42, 0, 15, METAL);
  box(g, -0.9, -0.84, -0.32, 0.32, 9, 10, METAL);
  box(g, 0.42, 0.9, -0.4, 0.38, 0, 15, { top: "b", front: "b", side: "c" });
  for (const z of [3, 8, 13]) line(g, 0.46, 0.86, 0.38, z, "c");
  for (const z of [5, 10]) line(g, 0.6, 0.72, 0.38, z, "K");
  // top with a lighter front lip
  box(g, -0.98, 0.98, -0.46, 0.46, 15, 18, WOOD);
  line(g, -0.98, 0.98, 0.46, 17, "w");
  // monitor: foot, neck, body, then the screen face toward the seat
  box(g, -0.14, 0.14, -0.36, -0.2, 18, 19, METAL);
  box(g, -0.04, 0.04, -0.32, -0.26, 19, 25, METAL);
  box(g, -0.5, 0.5, -0.32, -0.26, 23, 41, { top: "T", front: "U", side: "T", outline: true });
  const sv = -0.26;
  if (screen === "off") {
    face(g, -0.44, 0.44, sv, 25, 39, "V");
    line(g, 0.2, 0.36, sv, 36, "A");
  } else {
    face(g, -0.44, 0.44, sv, 25, 39, "x");
    const lines: Array<[number, number, string]> = screen === "a"
      ? [[-0.38, 0.1, "l"], [-0.3, 0.3, "g"], [-0.3, -0.02, "y"], [-0.38, 0.22, "l"], [-0.22, 0.38, "Q"]]
      : [[-0.38, 0.18, "l"], [-0.3, 0.1, "g"], [-0.3, 0.26, "y"], [-0.38, -0.06, "l"], [-0.22, 0.2, "Q"]];
    lines.forEach(([u0, u1, ch], i) => line(g, u0, u1, sv, 36 - i * 2.5, ch));
    line(g, 0.3, 0.38, sv, 26, "g");
  }
  // keyboard, mouse, mug and the variant prop
  box(g, -0.36, 0.24, 0.02, 0.24, 18, 19, { top: "i", front: "j", side: "h" });
  line(g, -0.34, 0.22, 0.13, 19, "h");
  box(g, 0.34, 0.44, 0.08, 0.2, 18, 19, { top: "J", front: "h", side: "h" });
  const mug = MUGS[variant % MUGS.length] ?? MUGS[0];
  box(g, 0.6, 0.72, -0.2, -0.08, 18, 23, mug);
  leftProp(g, variant);
  // silhouette outline
  const solid = (x: number, y: number): boolean => (g[y]?.[x] ?? ".") !== "." && g[y]?.[x] !== "*";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (solid(x, y)) continue;
    if (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1)) (g[y] as string[])[x] = "*";
  }
  return g.map((r) => r.map((c) => (c === "*" ? "o" : c)));
}

/** Crops all states of one variant to a shared box so they swap without shifting. */
function variantArt(variant: number): Record<ScreenState, SpriteArt> {
  const states: ScreenState[] = ["a", "b", "off"];
  const grids = states.map((s) => deskRows(variant, s));
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (const g of grids) g.forEach((r, y) => r.forEach((c, x) => {
    if (c === ".") return;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }));
  const out = {} as Record<ScreenState, SpriteArt>;
  states.forEach((s, i) => {
    const g = grids[i] ?? [];
    out[s] = { ax: AX - x0, ay: AY - y0, rows: g.slice(y0, y1 + 1).map((r) => r.slice(x0, x1 + 1).join("")) };
  });
  return out;
}

export const DESK_VARIANTS = 3;

/** `desk<variant>_<a|b|off>`: two typing frames and the idle screen for each variant. */
export const DESK_ART: Readonly<Record<string, SpriteArt>> = Object.fromEntries(
  Array.from({ length: DESK_VARIANTS }, (_, v) => variantArt(v)).flatMap((art, v) =>
    (Object.entries(art) as Array<[ScreenState, SpriteArt]>).map(([s, a]) => [`desk${v}_${s}`, a]),
  ),
);
