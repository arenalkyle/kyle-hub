// Chairs split into a back layer and a front layer so a seated character can be drawn between them:
// back layer -> character -> front layer. The backrest sits behind the sitter; it is in the front layer when
// that side faces the camera (seat facing NE or NW) and in the back layer otherwise (SE, SW).
import type { Dir } from "../../../../core/domain/office";
import { Kit, shade } from "./kit";
import type { SpriteArt } from "./furniture";

export type ChairKind = "office" | "leather" | "stool";

export interface ChairLayers {
  back: SpriteArt;
  /** Absent when the chair has nothing in front of the sitter (stools). */
  front?: SpriteArt;
}

const W = 56;
const H = 64;
const AX = 28;
const AY = 48;

/** Facing as a floor direction (u = +x, v = +y). */
const FACING: Record<Dir, { u: number; v: number }> = {
  NE: { u: 0, v: -1 },
  SE: { u: 1, v: 0 },
  SW: { u: 0, v: 1 },
  NW: { u: -1, v: 0 },
};

/** Seat top height in px; seated characters are lifted so their hips rest here. */
export const SEAT_Z = 7;
export const LEATHER_SEAT_Z = 10;

/** True when the backrest of a seat facing `dir` is on the camera side (drawn after the sitter). */
export const backrestInFront = (dir: Dir): boolean => FACING[dir].u + FACING[dir].v < 0;

function build(kind: ChairKind, dir: Dir, layer: "back" | "front"): Kit {
  const k = new Kit(W, H, AX, AY);
  const f = FACING[dir];
  const bu = -f.u, bv = -f.v; // direction of the backrest from the seat centre
  const front = backrestInFront(dir);
  const mine = (isBackrest: boolean): boolean => (isBackrest ? front === (layer === "front") : layer === "back");
  const R = kind === "leather" ? 0.36 : kind === "stool" ? 0.24 : 0.3;
  const seatZ = kind === "leather" ? LEATHER_SEAT_Z : SEAT_Z;
  const col = kind === "leather"
    ? { seat: "#7a4126", back: "#6b371f", arm: "#4a2615", base: "#2a2d33" }
    : kind === "stool"
      ? { seat: "#5c6678", back: "#5c6678", arm: "#444d5f", base: "#2a2d33" }
      : { seat: "#58637a", back: "#4a546a", arm: "#3a4256", base: "#2a2d33" };
  if (mine(false)) {
    // star base, pole, cushion
    k.box(-R, R, -0.04, 0.04, 0, 2, col.base);
    k.box(-0.04, 0.04, -R, R, 0, 2, col.base);
    k.box(-0.04, 0.04, -0.04, 0.04, 2, seatZ - 3, col.base);
    k.box(-R, R, -R, R, seatZ - 3, seatZ, col.seat, true);
  }
  if (kind !== "stool" && mine(true)) {
    const t = kind === "leather" ? 0.12 : 0.08;
    const h = kind === "leather" ? 24 : 15;
    const z0 = seatZ + 1;
    if (bv !== 0) {
      const v0 = bv > 0 ? R - t : -R;
      k.box(-R + 0.02, R - 0.02, v0, v0 + t, z0, z0 + h, { top: col.back, front: shade(col.back, 0.82), side: shade(col.back, 0.64) }, true);
    } else {
      const u0 = bu > 0 ? R - t : -R;
      k.box(u0, u0 + t, -R + 0.02, R - 0.02, z0, z0 + h, { top: col.back, front: shade(col.back, 0.82), side: shade(col.back, 0.64) }, true);
    }
  }
  if (kind !== "stool") {
    // armrests along the two sides of the seat. The far one (-u or -v) is behind the sitter and goes in the back
    // layer; only the near one covers the sitter's hips. (Both used to be in front, so the far arm hid the sitter's face.)
    const arm = kind === "leather" ? 0.09 : 0.06;
    const lat = f.u === 0 ? [[-R, -R + arm, -R + 0.02, R - 0.02], [R - arm, R, -R + 0.02, R - 0.02]] : [[-R + 0.02, R - 0.02, -R, -R + arm], [-R + 0.02, R - 0.02, R - arm, R]];
    const [far, near] = lat as [number[], number[]];
    const mineArm = layer === "front" ? near : far;
    const [u0, u1, v0, v1] = mineArm as [number, number, number, number];
    k.box(u0, u1, v0, v1, seatZ, seatZ + (kind === "leather" ? 6 : 4), col.arm, true);
  }
  return k;
}

function layersFor(kind: ChairKind, dir: Dir): ChairLayers {
  const back = build(kind, dir, "back");
  const front = build(kind, dir, "front");
  const hasFront = front.g.some((r) => r.some((c) => c !== "."));
  const kits = hasFront ? [back, front] : [back];
  for (const k of kits) k.outlineInside();
  const [b, f] = Kit.crop(kits);
  return hasFront ? { back: b as SpriteArt, front: f as SpriteArt } : { back: b as SpriteArt };
}

const cache = new Map<string, ChairLayers>();

/** Layers for a chair kind facing `dir` (cached). Generated on first use. */
export function chairLayers(kind: ChairKind, dir: Dir): ChairLayers {
  const key = `${kind}:${dir}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = layersFor(kind, dir);
  cache.set(key, out);
  return out;
}

/** Sprite names the renderer registers: `chair:<kind>:<dir>:<back|front>`. */
export const CHAIR_ART: Readonly<Record<string, SpriteArt>> = Object.fromEntries(
  (["office", "leather", "stool"] as const).flatMap((kind) =>
    (["NE", "SE", "SW", "NW"] as const).flatMap((dir) => {
      const l = chairLayers(kind, dir);
      return [[`chair:${kind}:${dir}:back`, l.back], ...(l.front ? [[`chair:${kind}:${dir}:front`, l.front]] : [])];
    }),
  ),
);
