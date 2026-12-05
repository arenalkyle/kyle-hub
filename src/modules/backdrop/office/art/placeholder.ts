// Placeholder art for v2 furniture kinds: coloured iso boxes sized to the footprint (replaced by real art in 24.x).
// Pure data plus one canvas painter; bitmaps are cached per (kind, footprint, wall).
import type { FurnitureKind } from "../../../../core/domain/office";

export interface PlaceholderLook {
  /** Top-face colour; the front and side faces are shaded from it. */
  color: string;
  /** Height in px. */
  h: number;
  /** Optional screen colour inset on the front face. */
  screen?: string;
  /** Thin panel (TV, boards): depth in tiles, hugging the back edge of the footprint. */
  thin?: number;
  /** Raised off the floor when the placement touches the back wall (y === 0). */
  wallZ?: number;
  /** Backrest strip along the back edge: height px and depth in tiles. */
  back?: { h: number; depth: number };
  /** Footprint inset in tiles (rounded objects). */
  inset?: number;
}

export const PLACEHOLDER_LOOKS: Partial<Record<FurnitureKind, PlaceholderLook>> = {
  sofa: { color: "#8b5a7a", h: 11, back: { h: 24, depth: 0.28 }, inset: 0.04 },
  beanBag: { color: "#d9822b", h: 12, inset: 0.12 },
  coffeeTable: { color: "#8a6a45", h: 9, inset: 0.08 },
  tv: { color: "#2a2d33", h: 34, screen: "#4d8fd0", thin: 0.16 },
  pingPong: { color: "#2f7d5b", h: 14, inset: 0.04 },
  arcade: { color: "#6a3fa0", h: 38, screen: "#7fe0ff", inset: 0.1 },
  foosball: { color: "#a4672f", h: 15, inset: 0.06 },
  vending: { color: "#c0392b", h: 38, screen: "#f4d36a", inset: 0.06 },
  coffeeMachine: { color: "#4a4a4f", h: 20, screen: "#e9a23b", inset: 0.14 },
  fridge: { color: "#d8dde2", h: 38, inset: 0.1 },
  whiteboard: { color: "#eef0f2", h: 28, thin: 0.12, wallZ: 14 },
  corkBoard: { color: "#b5864e", h: 24, thin: 0.12, wallZ: 16 },
  reception: { color: "#7a5230", h: 17, inset: 0.04 },
  copier: { color: "#c9c4b4", h: 17, inset: 0.06 },
  printer: { color: "#d7d0bc", h: 11, inset: 0.14 },
  crt: { color: "#cfc7a8", h: 18, screen: "#3cae7a", inset: 0.16 },
  tower: { color: "#cfc7a8", h: 24, inset: 0.24 },
};

const shade = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number): string => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
};

export interface PlaceholderBitmap {
  canvas: HTMLCanvasElement;
  /** Pixel of the footprint centre at floor level. */
  ax: number;
  ay: number;
}

const cache = new Map<string, PlaceholderBitmap>();

/** Bitmap of a placeholder for `kind` on a `w` x `h` footprint; undefined when the kind has no placeholder look. */
export function placeholderBitmap(kind: FurnitureKind, w: number, h: number, wall: boolean): PlaceholderBitmap | undefined {
  const look = PLACEHOLDER_LOOKS[kind];
  if (!look) return undefined;
  const key = `${kind}:${w}x${h}:${wall ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lift = wall ? look.wallZ ?? 0 : 0;
  const total = look.h + lift + (look.back?.h ?? 0);
  const ax = Math.round(((w + h) / 2) * 16) + 3;
  const ay = Math.round(((w + h) / 2) * 8) + total + 3;
  const canvas = document.createElement("canvas");
  canvas.width = ax + Math.round(((w + h) / 2) * 16) + 3;
  canvas.height = ay + Math.round(((w + h) / 2) * 8) + 3;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("2d context unavailable");
  const pt = (u: number, v: number, z: number): [number, number] => [ax + (u - v) * 16, ay + (u + v) * 8 - z];
  const quad = (pts: Array<[number, number]>, fill: string): void => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = "rgba(30,20,14,0.55)";
    g.lineWidth = 1;
    g.stroke();
  };
  const box = (u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, c: string): void => {
    quad([pt(u0, v1, z1), pt(u1, v1, z1), pt(u1, v1, z0), pt(u0, v1, z0)], shade(c, 0.82));
    quad([pt(u1, v0, z1), pt(u1, v1, z1), pt(u1, v1, z0), pt(u1, v0, z0)], shade(c, 0.64));
    quad([pt(u0, v0, z1), pt(u1, v0, z1), pt(u1, v1, z1), pt(u0, v1, z1)], c);
  };
  const ins = look.inset ?? 0;
  const u0 = -w / 2 + ins, u1 = w / 2 - ins;
  let v0 = -h / 2 + ins, v1 = h / 2 - ins;
  if (look.thin) {
    v0 = -h / 2 + 0.04;
    v1 = v0 + look.thin;
  }
  const z0 = lift, z1 = lift + look.h;
  box(u0, u1, v0, v1, z0, z1, look.color);
  if (look.back) box(u0, u1, v0, v0 + look.back.depth, z1, z1 + look.back.h, shade(look.color, 0.92));
  if (look.screen) {
    const zh = z1 - z0;
    const sz0 = z0 + zh * 0.2, sz1 = z1 - zh * 0.12;
    const su0 = u0 + (u1 - u0) * 0.1, su1 = u1 - (u1 - u0) * 0.1;
    quad([pt(su0, v1, sz1), pt(su1, v1, sz1), pt(su1, v1, sz0), pt(su0, v1, sz0)], look.screen);
  }
  const out = { canvas, ax, ay };
  cache.set(key, out);
  return out;
}
