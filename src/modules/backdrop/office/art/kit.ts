// Iso prop kit: boxes, panels, screens and octagonal prisms rasterised into ASCII rows.
// Props are authored in object space (u along +x, v along +y, z up in px; 1 tile = 32 x 16 px on screen)
// and drawn painter-style, so callers add parts back to front. Outlines are applied inside the silhouette
// (`outlineInside`), never as a ring around it, so a sprite never paints outside its own shape.
import type { Palette } from "../pixel";
import { FURN_PAL } from "./palette";
import type { Area, SpriteArt } from "./furniture";

export interface Pt { x: number; y: number }

/** Three face colours: palette slot chars or `#rrggbb` hex strings. */
export interface Style { top: string; front: string; side: string }

export const shade = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number): string => Math.min(255, Math.max(0, Math.round(v * k))).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
};

const mixHex = (a: string, b: string, t: number): string => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s: number): string => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
};

/** A box style shaded from one colour: lit top, mid front (+v), dark side (+u). */
export const solid = (hex: string): Style => ({ top: hex, front: shade(hex, 0.82), side: shade(hex, 0.64) });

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

export class Kit {
  readonly g: string[][];
  readonly pal: Record<string, string> = {};
  private readonly dyn = new Map<string, string>();
  private nextCode = 0x100;
  private readonly areaMap: Record<string, Area> = {};
  private readonly pointMap: Record<string, Pt[]> = {};
  /** 0, or 2 for a 180 degree turn: parts are authored for the unturned object and mapped on draw. */
  turn: 0 | 2 = 0;

  constructor(readonly W: number, readonly H: number, readonly AX: number, readonly AY: number, private readonly base: Palette = FURN_PAL) {
    this.g = Array.from({ length: H }, () => new Array<string>(W).fill("."));
  }

  /** A palette slot char for a colour: slot chars pass through, hex strings get a private slot. */
  c(colour: string): string {
    if (!colour.startsWith("#")) return colour;
    const hit = this.dyn.get(colour);
    if (hit) return hit;
    const ch = String.fromCharCode(this.nextCode++);
    this.dyn.set(colour, ch);
    this.pal[ch] = colour;
    return ch;
  }

  proj(u: number, v: number, z: number): Pt {
    return { x: this.AX + (u - v) * 16, y: this.AY + (u + v) * 8 - z };
  }

  private fill(poly: readonly Pt[], ch: string, mask?: Uint8Array): void {
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(this.W - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(this.H - 1, Math.ceil(Math.max(...ys)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inside(poly, x + 0.5, y + 0.5)) continue;
      (this.g[y] as string[])[x] = ch;
      if (mask) mask[y * this.W + x] = 1;
    }
  }

  private ext(a: number, b: number): [number, number] {
    return this.turn === 2 ? [-b, -a] : [a, b];
  }

  /** Axis-aligned box: draws the three faces the camera sees (top, +v front, +u side). `edge` outlines the box's own silhouette. */
  box(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, s: Style | string, edge = false): void {
    const st: Style = typeof s === "string" ? solid(s) : s;
    const [a0, a1] = this.ext(u0, u1);
    const [b0, b1] = this.ext(v0, v1);
    const mask = edge ? new Uint8Array(this.W * this.H) : undefined;
    const P = (u: number, v: number, z: number): Pt => this.proj(u, v, z);
    this.fill([P(a0, b1, z1), P(a1, b1, z1), P(a1, b1, z0), P(a0, b1, z0)], this.c(st.front), mask);
    this.fill([P(a1, b0, z1), P(a1, b1, z1), P(a1, b1, z0), P(a1, b0, z0)], this.c(st.side), mask);
    this.fill([P(a0, b0, z1), P(a1, b0, z1), P(a1, b1, z1), P(a0, b1, z1)], this.c(st.top), mask);
    if (mask) this.edgePass(mask);
  }

  /** A thin box: `depth` tiles thick on the v axis (or u when `alongV`), e.g. a board or glass pane. */
  panel(u0: number, u1: number, v: number, depth: number, z0: number, z1: number, s: Style | string, edge = false): void {
    this.box(u0, u1, v, v + depth, z0, z1, s, edge);
  }

  /** Vertical octagonal prism ("cylinder") centred on (cu, cv). Colours must be hex. */
  prism(cu: number, cv: number, r: number, z0: number, z1: number, s: { top: string; front: string; side: string }, edge = false): void {
    const [mu] = this.ext(cu, cu);
    const [mv] = this.ext(cv, cv);
    const mask = edge ? new Uint8Array(this.W * this.H) : undefined;
    const ang = (k: number): number => ((k + 0.5) * Math.PI) / 4;
    const vx = (k: number): [number, number] => [mu + Math.cos(ang(k)) * r, mv + Math.sin(ang(k)) * r];
    for (let k = 0; k < 8; k++) {
      const mid = ang(k) + Math.PI / 8; // outward normal of edge k..k+1
      const nu = Math.cos(mid), nv = Math.sin(mid);
      if (nu + nv <= 0.05) continue;
      const [ua, va] = vx(k), [ub, vb] = vx(k + 1);
      const t = nv / (nu + nv);
      const col = mixHex(s.side, s.front, Math.min(1, Math.max(0, t)));
      this.fill([this.proj(ua, va, z1), this.proj(ub, vb, z1), this.proj(ub, vb, z0), this.proj(ua, va, z0)], this.c(col), mask);
    }
    const top = Array.from({ length: 8 }, (_, k) => {
      const [u, v] = vx(k);
      return this.proj(u, v, z1);
    });
    this.fill(top, this.c(s.top), mask);
    if (mask) this.edgePass(mask);
  }

  /** Flat rectangle on the +v plane facing +v (`dir` 1) or -v (`dir` -1, drawn only when the turn makes it face the camera). */
  face(u0: number, u1: number, v: number, z0: number, z1: number, colour: string, dir: 1 | -1 = 1): void {
    const [a0, a1] = this.ext(u0, u1);
    const [b] = this.ext(v, v);
    const wd = this.turn === 2 ? -dir : dir;
    if (wd < 0) return;
    this.fill([this.proj(a0, b, z1), this.proj(a1, b, z1), this.proj(a1, b, z0), this.proj(a0, b, z0)], this.c(colour));
  }

  /** Flat rectangle on the +u side plane (visible when it faces +u). */
  faceSide(v0: number, v1: number, u: number, z0: number, z1: number, colour: string, dir: 1 | -1 = 1): void {
    const [b0, b1] = this.ext(v0, v1);
    const [a] = this.ext(u, u);
    const wd = this.turn === 2 ? -dir : dir;
    if (wd < 0) return;
    this.fill([this.proj(a, b0, z1), this.proj(a, b1, z1), this.proj(a, b1, z0), this.proj(a, b0, z0)], this.c(colour));
  }

  /** One-pixel-high line on a +v face. */
  line(u0: number, u1: number, v: number, z: number, colour: string, dir: 1 | -1 = 1): void {
    this.face(u0, u1, v, z, z + 1, colour, dir);
  }

  /** Flat rectangle on a horizontal plane at height z (rugs, keys, paper, screens lying flat). */
  top(u0: number, u1: number, v0: number, v1: number, z: number, colour: string): void {
    const [a0, a1] = this.ext(u0, u1);
    const [b0, b1] = this.ext(v0, v1);
    this.fill([this.proj(a0, b0, z), this.proj(a1, b0, z), this.proj(a1, b1, z), this.proj(a0, b1, z)], this.c(colour));
  }

  /** Screen on a +v face: bezel box is the caller's; this fills the lit area. */
  screen(u0: number, u1: number, v: number, z0: number, z1: number, colour: string): void {
    this.face(u0, u1, v, z0, z1, colour);
  }

  /** Names a drawable area on a +v face (unturned kits only); the pixels are not painted. */
  mark(name: string, u0: number, u1: number, v: number, z0: number, z1: number): void {
    const p = this.proj(u0, v, z1);
    this.areaMap[name] = { x: Math.round(p.x), y: Math.round(p.y), w: Math.round((u1 - u0) * 16), h: Math.round(z1 - z0), skew: 0.5 };
  }

  /** Records a named point (absolute kit pixel). */
  point(name: string, u: number, v: number, z: number): void {
    const p = this.proj(u, v, z);
    (this.pointMap[name] ??= []).push({ x: Math.floor(p.x), y: Math.floor(p.y) });
  }

  /** Paints one pixel in object space (small details). */
  dot(u: number, v: number, z: number, colour: string): void {
    const [a] = this.ext(u, u);
    const [b] = this.ext(v, v);
    const p = this.proj(a, b, z);
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x >= 0 && y >= 0 && x < this.W && y < this.H) (this.g[y] as string[])[x] = this.c(colour);
  }

  private edgePass(mask: Uint8Array): void {
    const W = this.W, H = this.H;
    const m = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
    const edges: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!m(x, y)) continue;
      if (!m(x + 1, y) || !m(x - 1, y) || !m(x, y + 1) || !m(x, y - 1)) edges.push(y * W + x);
    }
    const o = this.c("o");
    for (const i of edges) (this.g[Math.floor(i / W)] as string[])[i % W] = o;
  }

  /**
   * Outlines the whole sprite: every solid pixel with a transparent 4-neighbour (or on the sprite border)
   * becomes the outline colour. The ring stays inside the sprite's own silhouette.
   */
  outlineInside(keep: ReadonlySet<string> = new Set()): void {
    const W = this.W, H = this.H;
    const solidAt = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && (this.g[y] as string[])[x] !== ".";
    const edges: Array<[number, number]> = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!solidAt(x, y) || keep.has((this.g[y] as string[])[x] as string)) continue;
      if (!solidAt(x + 1, y) || !solidAt(x - 1, y) || !solidAt(x, y + 1) || !solidAt(x, y - 1)) edges.push([x, y]);
    }
    const o = this.c("o");
    for (const [x, y] of edges) (this.g[y] as string[])[x] = o;
  }

  private bounds(): { x0: number; x1: number; y0: number; y1: number } {
    let x0 = this.W, x1 = -1, y0 = this.H, y1 = -1;
    this.g.forEach((r, y) => r.forEach((c, x) => {
      if (c === ".") return;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }));
    return { x0, x1, y0, y1 };
  }

  /** Crops to the union of the given kits' bounds (so frames of one object swap without shifting) and returns each as art. */
  static crop(kits: readonly Kit[]): SpriteArt[] {
    let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
    for (const k of kits) {
      const b = k.bounds();
      x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
    }
    if (x1 < 0) throw new Error("kit: empty sprite");
    return kits.map((k) => {
      const areas = Object.fromEntries(Object.entries(k.areaMap).map(([n, a]) => [n, { ...a, x: a.x - k.AX, y: a.y - k.AY }]));
      const points = Object.fromEntries(Object.entries(k.pointMap).map(([n, ps]) => [n, ps.map((q) => ({ x: q.x - k.AX, y: q.y - k.AY }))]));
      return {
        ax: k.AX - x0,
        ay: k.AY - y0,
        rows: k.g.slice(y0, y1 + 1).map((r) => r.slice(x0, x1 + 1).join("")),
        pal: { ...k.base, ...k.pal },
        ...(Object.keys(areas).length > 0 ? { areas } : {}),
        ...(Object.keys(points).length > 0 ? { points } : {}),
      };
    });
  }

  art(): SpriteArt {
    return Kit.crop([this])[0] as SpriteArt;
  }
}
