// Placeholder art for v2 furniture kinds: iso-kit boxes sized to the footprint (replaced by real art in 24.2).
// Pure: returns ASCII rows plus a palette, so it is unit-tested without a canvas; the renderer bakes it.
import type { FurnitureKind } from "../../../../core/domain/office";
import { Kit, solid, type Style } from "./kit";
import type { SpriteArt } from "./furniture";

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
  /** Drawn as an octagonal prism on square footprints. */
  round?: boolean;
}

export const PLACEHOLDER_LOOKS: Partial<Record<FurnitureKind, PlaceholderLook>> = {
  sofa: { color: "#8b5a7a", h: 11, back: { h: 24, depth: 0.28 }, inset: 0.04 },
  beanBag: { color: "#d9822b", h: 12, inset: 0.12, round: true },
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

const PAD = 4;

/** Glass partition: a metal base rail, posts every tile and a top rail; the panes stay open so the room behind shows. */
function partitionKit(w: number, h: number): Kit {
  const span = w + h;
  const total = 34;
  const k = new Kit(span * 16 + PAD * 2, span * 8 + total + PAD * 2, Math.round((span / 2) * 16) + PAD, Math.round((span / 2) * 8) + total + PAD);
  const alongU = w >= h;
  const frame: Style = solid("#8a949f");
  const glass = "#cfe9f2";
  const len = alongU ? w : h;
  const a = -len / 2;
  const t = 0.05;
  const seg = (s0: number, s1: number, z0: number, z1: number, st: Style | string): void => {
    if (alongU) k.box(s0, s1, -t, t, z0, z1, st, true);
    else k.box(-t, t, s0, s1, z0, z1, st, true);
  };
  seg(a, a + len, 0, 4, frame); // base rail
  seg(a, a + len, 30, 33, frame); // top rail
  for (let i = 0; i <= len; i++) seg(a + i - (i === len ? 0.08 : 0), a + i + (i === 0 ? 0.08 : 0), 4, 30, frame);
  // a few glints on the panes (opaque pixels, no alpha)
  for (let i = 0; i < len; i++) {
    const c = a + i + 0.5;
    const u = alongU ? c : 0, v = alongU ? 0 : c;
    k.dot(u - 0.12, v - 0.12, 22, glass);
    k.dot(u - 0.08, v - 0.08, 20, glass);
  }
  return k;
}

/** Art for a placeholder of `kind` on a `w` x `h` footprint; undefined when the kind has none. */
export function placeholderArt(kind: FurnitureKind, w: number, h: number, wall: boolean): SpriteArt | undefined {
  if (kind === "partition") {
    const k = partitionKit(w, h);
    return k.art();
  }
  const look = PLACEHOLDER_LOOKS[kind];
  if (!look) return undefined;
  const lift = wall ? look.wallZ ?? 0 : 0;
  const total = look.h + lift + (look.back?.h ?? 0);
  const span = w + h;
  const k = new Kit(span * 16 + PAD * 2, span * 8 + total + PAD * 2, Math.round((span / 2) * 16) + PAD, Math.round((span / 2) * 8) + total + PAD);
  const ins = look.inset ?? 0;
  const u0 = -w / 2 + ins, u1 = w / 2 - ins;
  let v0 = -h / 2 + ins, v1 = h / 2 - ins;
  if (look.thin) {
    v0 = -h / 2 + 0.04;
    v1 = v0 + look.thin;
  }
  const z0 = lift, z1 = lift + look.h;
  if (look.round && w === h) {
    k.prism(0, 0, Math.min(u1 - u0, v1 - v0) / 2, z0, z1, solid(look.color), true);
  } else {
    k.box(u0, u1, v0, v1, z0, z1, solid(look.color), true);
  }
  if (look.back) k.box(u0, u1, v0, v0 + look.back.depth, z1, z1 + look.back.h, solid(look.color), true);
  if (look.screen) {
    const zh = z1 - z0;
    const sz0 = z0 + zh * 0.2, sz1 = z1 - zh * 0.12;
    k.face(u0 + (u1 - u0) * 0.1, u1 - (u1 - u0) * 0.1, v1, sz0, sz1, look.screen);
  }
  return k.art();
}
