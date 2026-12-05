import type { CharPose, CharacterView, Dir, Look } from "../../../core/domain/office";
import { CHAR_FRAMES as CHAR_ART } from "./art/frames";
import { BOSS_PAL, HAIR_TONES, OUTFITS, OUTLINE, SKIN_TONES, TIE } from "./art/palette";
import { overlayRows, sprite, type Palette, type Sprite } from "./pixel";

/** Art views: SE and NE are 3/4 views; FR is the front-facing seated view (SW-facing seats). */
export type View = "SE" | "NE" | "FR";

/** Facing to art view: SE and SW draw the front, NE and NW the back (mirrored for the west side). A seated pose facing SW (north-side desk seats) uses the front-facing seated frames, unmirrored. */
export function poseFor(dir: Dir, pose?: CharPose): { view: View; flip: boolean } {
  switch (dir) {
    case "SE": return { view: "SE", flip: false };
    case "SW": return pose === "sit-type" || pose === "sit-idle" ? { view: "FR", flip: false } : { view: "SE", flip: true };
    case "NE": return { view: "NE", flip: false };
    case "NW": return { view: "NE", flip: true };
  }
}

function frameName(pose: CharPose, frame: number): string {
  switch (pose) {
    case "walk": return `walk${frame % 4}`;
    case "sit-type": return frame % 2 === 0 ? "sitA" : "sitB";
    case "sit-idle": return "sitIdle";
    case "stand": return "stand";
    case "hand-over": return "handOver";
    case "play": return `play${frame % 2}`;
    case "drink": return "drink";
  }
}

function shade(hex: string, k = 0.86): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number): string => Math.round(v * k).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

function artRows(key: string): readonly string[] {
  const rows = CHAR_ART[key];
  if (!rows) throw new Error(`office art: missing ${key}`);
  return rows;
}

/** Slot colours for a look: skin, hair, outfit, shirt (pane colour on outfit 2). */
function lookPalette(look: Look): Palette {
  const outfit = OUTFITS[look.outfit];
  if (!outfit) throw new Error(`office: outfit ${look.outfit} out of range`);
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[0];
  const hair = HAIR_TONES[look.hairColor] ?? HAIR_TONES[0];
  return {
    s: skin,
    S: shade(skin),
    h: hair,
    H: shade(hair),
    t: outfit.t,
    T: outfit.T,
    u: look.shirt && look.outfit === 2 ? look.shirt : outfit.u,
    b: outfit.b,
    B: outfit.B,
    k: "#3a2e28",
    e: "#1c1714",
    p: "#fbfaf4",
    o: OUTLINE,
    L: "#3fb4a8",
  };
}

/** Boss tie and collar on rows 12..17 (torso), transparent elsewhere. */
const BOSS_TIE: readonly string[] = [
  ...Array.from({ length: 12 }, () => ".".repeat(14)),
  "....uuuu......",
  "....T.rr.T....",
  "....T.rr.T....",
  "......rr......",
  "......rr......",
  "......rr......",
  ...Array.from({ length: 6 }, () => ".".repeat(14)),
];

const cache = new Map<string, Sprite>();

/**
 * Character sprite for a role, look, view, pose and frame. `boss` uses the worker
 * front-view frames with the boss palette and tie. Interns draw the lanyard in their base frames.
 */
export function characterSprite(
  role: CharacterView["role"] | "boss",
  look: Look,
  view: View,
  pose: CharPose,
  frame: number,
): Sprite {
  const key = `${role}|${view}|${pose}|${frame % 4}|${look.outfit}|${look.skin}|${look.hairStyle}|${look.hairColor}|${look.shirt ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const artRole = role === "intern" ? "intern" : "worker";
  const base = artRows(`${artRole}_${view}_${frameName(pose, frame)}`);
  const ov: "SE" | "NE" = view === "NE" ? "NE" : "SE";
  let rows: readonly string[];
  let palette: Palette;
  if (role === "boss") {
    rows = overlayRows(base, BOSS_TIE);
    palette = { ...BOSS_PAL, k: "#3a2e28", o: OUTLINE, e: "#1c1714", p: "#fbfaf4", L: "#3fb4a8", r: TIE };
  } else {
    rows = overlayRows(base, artRows(`outfit_${artRole}_${ov}_${look.outfit}`));
    rows = overlayRows(rows, artRows(`hair_${artRole}_${ov}_${look.hairStyle}`));
    palette = lookPalette(look);
  }
  const s = sprite(rows, palette);
  cache.set(key, s);
  return s;
}
