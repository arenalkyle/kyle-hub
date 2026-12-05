// Worker desks built from the iso prop kit so variants and both facings stay cheap.
// Footprint: 2 tiles along x, 1 along y. A "NE" desk has its seat on the +y side and the screen faces the camera;
// a "SW" desk is the same desk turned 180 degrees: its seat is on the -y side and the camera sees the back of the monitor.
import { Kit, type Style } from "./kit";
import type { SpriteArt } from "./furniture";

const W = 64;
const H = 80;
const AX = 32;
const AY = 60;

export type ScreenState = "a" | "b" | "off";
export type DeskSide = "NE" | "SW";

const WOOD: Style = { top: "a", front: "b", side: "c" };
const METAL: Style = { top: "T", front: "U", side: "V" };
const FABRIC: Style = { top: "#7d94a8", front: "#667c90", side: "#52667a" };

/** Decoration at the left end of the desk, by variant. */
function leftProp(k: Kit, variant: number): void {
  switch (variant % 3) {
    case 0: // potted plant
      k.box(-0.86, -0.66, -0.36, -0.18, 18, 23, { top: "p", front: "R", side: "p" });
      k.box(-0.92, -0.6, -0.42, -0.12, 23, 26, { top: "f", front: "F", side: "F" });
      k.box(-0.84, -0.68, -0.34, -0.2, 26, 30, { top: "f", front: "F", side: "F" });
      break;
    case 1: // paper stack
      k.box(-0.88, -0.55, -0.1, 0.22, 18, 20, { top: "J", front: "H", side: "G" });
      k.box(-0.84, -0.58, -0.06, 0.18, 20, 21, { top: "J", front: "H", side: "G" });
      break;
    default: // desk lamp
      k.box(-0.86, -0.72, -0.36, -0.24, 18, 19, METAL);
      k.box(-0.81, -0.77, -0.32, -0.28, 19, 29, METAL);
      k.box(-0.88, -0.64, -0.38, -0.2, 28, 32, { top: "K", front: "k", side: "k" });
  }
}

const MUGS: Style[] = [
  { top: "v", front: "r", side: "p" },
  { top: "v", front: "I", side: "Q" },
  { top: "v", front: "w", side: "H" },
];

interface Item {
  /** Depth of the item's centre in object space (u + v); sorted per facing so overlaps draw back to front. */
  depth: number;
  draw(): void;
}

function monitor(k: Kit, screen: ScreenState): void {
  const sv = -0.26;
  k.box(-0.14, 0.14, -0.36, -0.2, 18, 19, METAL);
  k.box(-0.04, 0.04, -0.32, -0.26, 19, 25, METAL);
  if (k.turn === 2) {
    // back of the monitor: rear housing, vents, a status LED
    k.box(-0.5, 0.5, -0.32, -0.26, 23, 41, { top: "T", front: "U", side: "T" }, true);
    k.box(-0.3, 0.3, -0.42, -0.32, 25, 38, { top: "T", front: "T", side: "U" }, true);
    for (const z of [28, 31, 34]) k.line(-0.22, 0.22, -0.42, z, "V", -1);
    k.dot(0.42, -0.32, 26, screen === "a" ? "g" : screen === "b" ? "y" : "V");
    return;
  }
  k.box(-0.5, 0.5, -0.32, -0.26, 23, 41, { top: "T", front: "U", side: "T" }, true);
  if (screen === "off") {
    k.face(-0.44, 0.44, sv, 25, 39, "V");
    k.line(0.2, 0.36, sv, 36, "A");
  } else {
    k.face(-0.44, 0.44, sv, 25, 39, "x");
    const lines: Array<[number, number, string]> = screen === "a"
      ? [[-0.38, 0.1, "l"], [-0.3, 0.3, "g"], [-0.3, -0.02, "y"], [-0.38, 0.22, "l"], [-0.22, 0.38, "Q"]]
      : [[-0.38, 0.18, "l"], [-0.3, 0.1, "g"], [-0.3, 0.26, "y"], [-0.38, -0.06, "l"], [-0.22, 0.2, "Q"]];
    lines.forEach(([u0, u1, ch], i) => k.line(u0, u1, sv, 36 - i * 2.5, ch));
    k.line(0.3, 0.38, sv, 26, "g");
  }
}

function deskKit(variant: number, screen: ScreenState, side: DeskSide): Kit {
  const k = new Kit(W, H, AX, AY);
  k.turn = side === "SW" ? 2 : 0;
  // legs at the back left and front left; the right end stands on a drawer pedestal
  k.box(-0.92, -0.82, -0.42, -0.32, 0, 15, METAL);
  k.box(-0.92, -0.82, 0.32, 0.42, 0, 15, METAL);
  k.box(-0.9, -0.84, -0.32, 0.32, 9, 10, METAL);
  if (side === "SW") {
    // cable tray under the back edge (faces the camera on a turned desk) with a cable dropping to the floor
    k.box(-0.6, 0.38, -0.44, -0.3, 11, 13, { top: "X", front: "T", side: "U" });
    k.box(0.1, 0.14, -0.4, -0.36, 0, 11, "#2a2d33");
    k.box(0.06, 0.18, -0.42, -0.34, 0, 1, "#2a2d33");
  }
  k.box(0.42, 0.9, -0.4, 0.38, 0, 15, { top: "b", front: "b", side: "c" });
  for (const z of [3, 8, 13]) k.line(0.46, 0.86, 0.38, z, "c");
  for (const z of [5, 10]) k.line(0.6, 0.72, 0.38, z, "K");
  // the inner face of the pedestal (visible once the desk is turned)
  for (const z of [3, 8, 13]) k.faceSide(-0.36, 0.34, 0.42, z, z + 1, "c", -1);
  for (const z of [5, 10]) k.faceSide(-0.1, 0.1, 0.42, z, z + 1, "K", -1);
  // top with a lighter front lip
  k.box(-0.98, 0.98, -0.46, 0.46, 15, 18, WOOD);
  k.line(-0.98, 0.98, 0.46, 17, "w");
  k.line(-0.98, 0.98, -0.46, 17, "w", -1);
  const mug = MUGS[variant % MUGS.length] ?? MUGS[0] as Style;
  const items: Item[] = [
    { depth: -0.28, draw: () => monitor(k, screen) },
    {
      depth: 0.07,
      draw: () => {
        k.box(-0.36, 0.24, 0.02, 0.24, 18, 19, { top: "i", front: "j", side: "h" });
        k.line(-0.34, 0.22, 0.13, 19, "h");
        k.box(0.34, 0.44, 0.08, 0.2, 18, 19, { top: "J", front: "h", side: "h" });
      },
    },
    { depth: 0.52, draw: () => k.box(0.6, 0.72, -0.2, -0.08, 18, 23, mug) },
    { depth: -0.5, draw: () => leftProp(k, variant) },
  ];
  if (side === "SW") {
    // low divider on the edge shared with the facing desk (drawn after the monitor: it stands in front of it)
    items.push({ depth: -0.47, draw: () => k.box(-0.98, 0.98, -0.5, -0.44, 18, 27, FABRIC, true) });
  }
  const sign = side === "SW" ? -1 : 1;
  items.sort((a, b) => sign * (a.depth - b.depth));
  for (const it of items) it.draw();
  return k;
}

/** Crops all states of one variant and side to a shared box so they swap without shifting. */
function variantArt(variant: number, side: DeskSide): Record<ScreenState, SpriteArt> {
  const states: ScreenState[] = ["a", "b", "off"];
  const kits = states.map((s) => deskKit(variant, s, side));
  for (const k of kits) k.outlineInside();
  const arts = Kit.crop(kits);
  return Object.fromEntries(states.map((s, i) => [s, arts[i]])) as Record<ScreenState, SpriteArt>;
}

export const DESK_VARIANTS = 3;

/** `desk<variant>_<a|b|off>` (seat on +y, "NE") and `deskSW<variant>_<a|b|off>` (seat on -y): two typing frames and the idle screen. */
export const DESK_ART: Readonly<Record<string, SpriteArt>> = Object.fromEntries(
  (["NE", "SW"] as const).flatMap((side) =>
    Array.from({ length: DESK_VARIANTS }, (_, v) => variantArt(v, side)).flatMap((art, v) =>
      (Object.entries(art) as Array<[ScreenState, SpriteArt]>).map(([s, a]) => [`${side === "SW" ? "deskSW" : "desk"}${v}_${s}`, a]),
    ),
  ),
);
