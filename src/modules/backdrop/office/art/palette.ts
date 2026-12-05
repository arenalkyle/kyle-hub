import type { Palette } from "../pixel";

/** Shared outline colour for every sprite. */
export const OUTLINE = "#2a211b";

export const FLOOR_PAL: Palette = {
  a: "#d19c63",
  b: "#bf8852",
  c: "#9b6a3f",
  e: "#dcae78",
  d: "#8f5e36",
};

/** Darkest floor tone; the letterbox fill. */
export const FLOOR_DARKEST = "#8f5e36";

export const WALL_PAL: Palette = {
  C: "#fbf4dc",
  U: "#e7dcbc",
  W: "#f1e6c8",
  V: "#dfd0a8",
  v: "#e6d8b2",
  K: "#c9a27a",
  k: "#9b6b43",
  d: "#6b4428",
  o: OUTLINE,
  F: "#8c5a33",
  g: "#bfe6f5",
  G: "#f5fdff",
  w: "#fffdf6",
  e: "#2b241d",
  D: "#8a5532",
  B: "#a06a40",
  h: "#e0b44a",
};

export const FURN_PAL: Palette = {
  o: OUTLINE,
  a: "#e2b07c",
  b: "#c48a55",
  c: "#9a6639",
  d: "#6e4424",
  m: "#2b2d36",
  n: "#1e3a5f",
  x: "#2a4f78",
  l: "#9fe7f5",
  g: "#7fd38a",
  y: "#f2b84b",
  q: "#d4d6de",
  z: "#5a5e69",
  w: "#f7f4ec",
  r: "#d9534f",
  R: "#b5623d",
  p: "#8a4529",
  f: "#6fcf7a",
  F: "#3d8f52",
  v: "#3b2a1d",
  M: "#8a4a2c",
  N: "#6e3620",
  O: "#53281a",
  K: "#e8c05a",
  k: "#b8862e",
  C: "#5b6577",
  D: "#444d5f",
  A: "#343b4a",
  X: "#55595f",
  i: "#dfe2e9",
  h: "#b9bcc6",
  j: "#8e929c",
  T: "#3c404b",
  U: "#262931",
  V: "#17191f",
  J: "#f4f6fa",
  H: "#d7dbe3",
  G: "#aeb4bf",
  Q: "#86aef0",
  I: "#4f7fd1",
  E: "#2f5ca8",
  Y: "#e8c547",
  s: "#3fa6a0",
  t: "#efe3c2",
  u: "#8e6bbf",
};

export const PAPER_TAG = { plate: "#1c212b", ink: "#fbfaf4", bubble: "#ffffff", bang: "#d9342b" } as const;

/** Character slots. Eyes, paper, outline and lanyard are fixed; the rest come from the look. */
export interface CharSlots {
  s: string;
  S: string;
  h: string;
  H: string;
  t: string;
  T: string;
  u: string;
  b: string;
  B: string;
}

export const SKIN_TONES = ["#f6d7b8", "#e7b68d", "#c98f63", "#9c6443", "#6b4128"] as const;
export const HAIR_TONES = ["#2d2420", "#6b4a2b", "#b8743a", "#e0c27a", "#8a8f99", "#3d6fb0"] as const;

/** Outfit colours: top, top shade, accent, bottoms, bottoms shade. */
export const OUTFITS: ReadonlyArray<{ t: string; T: string; u: string; b: string; B: string }> = [
  { t: "#5b6b7a", T: "#48566a", u: "#f2f0ea", b: "#2f3a52", B: "#252e42" }, // 0 hoodie
  { t: "#b5483a", T: "#913a2e", u: "#f2e6c9", b: "#3b3b4f", B: "#2d2d3e" }, // 1 flannel
  { t: "#6d8b4a", T: "#587339", u: "#f5f5f0", b: "#55595f", B: "#43474d" }, // 2 sweater vest
  { t: "#fbfaf4", T: "#e4e2d8", u: "#3f7f8f", b: "#3d4a5c", B: "#303a48" }, // 3 lab coat
  { t: "#e4a45c", T: "#c98a45", u: "#fff3d6", b: "#3f63a8", B: "#33528d" }, // 4 t-shirt + jeans
  { t: "#4f8fbf", T: "#3e7aa8", u: "#f5f5f0", b: "#b89b6a", B: "#9c8256" }, // 5 polo + khakis
  { t: "#8a6fb5", T: "#735ba0", u: "#f2d36b", b: "#4d4d58", B: "#3c3c46" }, // 6 cardigan
  { t: "#e3dfd0", T: "#cbc6b3", u: "#d9534f", b: "#2c5f7a", B: "#224a5f" }, // 7 overalls
];

export const BOSS_PAL = {
  t: "#1f2d4a",
  T: "#17223a",
  u: "#f7f7f2",
  b: "#2b2f3a",
  B: "#20232c",
  h: "#2a2420",
  H: "#1d1714",
  s: "#f1cba3",
  S: "#d9ad85",
} as const;

export const TIE = "#b3282d";

/** Doormat under the entrance. */
export const MAT_PAL: Palette = { R: "#a64b3c", r: "#6e2e25", Y: "#d9a441" };
