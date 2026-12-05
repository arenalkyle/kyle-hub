// Kit-based art for the v2 props (lounge, games, kitchenette, reception, old tech). Everything is generated
// from box/panel/prism rules, so no PNGs ship. Objects are authored centred on the footprint, front facing +v
// (the lower-left face on screen). Surfaces that other code draws into (TV and arcade screens, whiteboard score,
// cork board, server LEDs) are exposed through `SpriteArt.areas` and `SpriteArt.points`.
import type { Dir, FurnitureKind } from "../../../../core/domain/office";
import { Kit, shade, solid, type Style } from "./kit";
import type { SpriteArt } from "./furniture";

const PAD = 4;

/** A kit sized for a w x h footprint and objects up to `zmax` px tall, anchored at the footprint centre on the floor. */
function mk(w: number, h: number, zmax: number): Kit {
  const span = w + h;
  return new Kit(span * 16 + PAD * 2, span * 8 + zmax + PAD * 2, Math.round((span / 2) * 16) + PAD, Math.round((span / 2) * 8) + zmax + PAD);
}

const S = (top: string, front: string, side: string): Style => ({ top, front, side });
/** `solid` with a lighter top (surfaces that catch the ceiling light). */
const lit = (hex: string): Style => ({ top: shade(hex, 1.12), front: shade(hex, 0.86), side: shade(hex, 0.66) });

const done = (k: Kit): SpriteArt => {
  k.outlineInside();
  return k.art();
};

// ---------------------------------------------------------------- lounge

export interface SeatLayers {
  back: SpriteArt;
  front?: SpriteArt;
  /** Seat cushion height in px (sitters are lifted to it). */
  seatZ: number;
}

/** Three-seat (or any width) sofa facing -v (NE): seat in the back layer, backrest and arms in front of the sitter. */
function sofaLayers(w: number, h: number): SeatLayers {
  const hw = w / 2, hh = h / 2;
  const fabric = "#8b5a7a";
  const back = mk(w, h, 30);
  back.box(-hw + 0.04, hw - 0.04, -hh + 0.1, hh - 0.04, 0, 4, solid("#4a3340"), true);
  for (let i = 0; i < w; i++) {
    const u0 = -hw + 0.18 + i * ((w - 0.36) / w), u1 = -hw + 0.18 + (i + 1) * ((w - 0.36) / w) - 0.02;
    back.box(u0, u1, -hh + 0.06, hh - 0.3, 4, 8, lit(fabric), true);
  }
  // Painter's order: the far arm (-u) sits behind both the sitters and the backrest, so it goes in the back layer;
  // the backrest then the near arm (+u) go in front. (The far arm used to be drawn last, over the backrest.)
  const armStyle = lit(shade(fabric, 0.85));
  back.box(-hw + 0.02, -hw + 0.18, -hh + 0.08, hh - 0.02, 0, 15, armStyle, true);
  const front = mk(w, h, 30);
  front.box(-hw + 0.18, hw - 0.18, hh - 0.3, hh - 0.02, 4, 18, lit(shade(fabric, 0.92)), true);
  for (let i = 1; i < w; i++) front.line(-hw + 0.18 + i * ((w - 0.36) / w), -hw + 0.18 + i * ((w - 0.36) / w) + 0.03, hh - 0.02, 5, shade(fabric, 0.6));
  front.line(-hw + 0.2, hw - 0.2, hh - 0.02, 15, shade(fabric, 1.15));
  front.box(hw - 0.18, hw - 0.02, -hh + 0.08, hh - 0.02, 0, 15, armStyle, true);
  const [b, f] = finishLayer(back, front) as [SpriteArt, SpriteArt];
  return { back: b, front: f, seatZ: 8 };
}

function finishLayer(...ks: Kit[]): SpriteArt[] {
  for (const k of ks) k.outlineInside();
  return Kit.crop(ks);
}

/** Round bean bag: whole bag behind the sitter, the low rim in front so the sitter sinks in. */
function beanBagLayers(seed: number): SeatLayers {
  const cols = ["#d9822b", "#3f8fb5", "#7a9a3a", "#c0504d"];
  const c = cols[seed % cols.length] as string;
  const back = mk(1, 1, 16), front = mk(1, 1, 16);
  const st = { top: shade(c, 1.1), front: shade(c, 0.86), side: shade(c, 0.66) };
  back.prism(0, 0, 0.42, 0, 9, st);
  back.prism(0, 0, 0.26, 9, 10, { top: shade(c, 0.78), front: shade(c, 0.78), side: shade(c, 0.78) });
  front.prism(0, 0, 0.42, 0, 5, st);
  const [bb, ff] = finishLayer(back, front);
  return { back: bb as SpriteArt, front: ff as SpriteArt, seatZ: 7 };
}

const seatCache = new Map<string, SeatLayers>();
/** Seat layers for a lounge seat placement (sofa or bean bag); `seed` varies bean bag colours. */
export function loungeSeatLayers(kind: "sofa" | "beanBag", w: number, h: number, _dir: Dir, seed = 0): SeatLayers {
  const key = `${kind}:${w}x${h}:${kind === "beanBag" ? seed % 4 : 0}`;
  let hit = seatCache.get(key);
  if (!hit) {
    hit = kind === "sofa" ? sofaLayers(w, h) : beanBagLayers(seed);
    seatCache.set(key, hit);
  }
  return hit;
}

function coffeeTable(w: number, h: number): SpriteArt {
  const k = mk(w, h, 20);
  const hw = w / 2, hh = h / 2;
  const wood = "#8a6a45";
  for (const [u, v] of [[-hw + 0.1, -hh + 0.1], [hw - 0.1, -hh + 0.1], [-hw + 0.1, hh - 0.1], [hw - 0.1, hh - 0.1]] as const) {
    k.box(u - 0.04, u + 0.04, v - 0.04, v + 0.04, 0, 8, solid("#3a2a1c"));
  }
  k.box(-hw + 0.04, hw - 0.04, -hh + 0.06, hh - 0.06, 8, 10, lit(wood), true);
  // magazines and a mug
  k.top(-hw * 0.5, -hw * 0.5 + 0.35, -0.12, 0.12, 10, "#d9d4c2");
  k.top(-hw * 0.5 + 0.08, -hw * 0.5 + 0.4, -0.06, 0.2, 10, "#4f8fbf");
  k.box(hw * 0.3, hw * 0.3 + 0.1, 0, 0.1, 10, 13, S("#f7f4ec", "#e0dccf", "#c7c2b3"), true);
  return done(k);
}

function tv(w: number, h: number): SpriteArt {
  const k = mk(w, h, 42);
  const hw = w / 2;
  k.box(-hw + 0.1, hw - 0.1, -0.2, 0.2, 0, 6, solid("#3b3f48"), true);
  k.box(-0.2, 0.2, -0.1, 0.1, 6, 9, solid("#2a2d33"));
  k.box(-hw + 0.06, hw - 0.06, -0.1, 0.1, 9, 38, solid("#1b1d22"), true);
  const u0 = -hw + 0.14, u1 = hw - 0.14;
  k.screen(u0, u1, 0.1, 11, 36, "#1f4c75");
  // a lit test card: soft bands and a glare streak, overwritten by live content later
  k.screen(u0, u1, 0.1, 11, 17, "#2a6aa3");
  k.screen(u0, u1, 0.1, 29, 36, "#2a6aa3");
  for (let i = 0; i < 6; i++) k.dot(u0 + 0.3 + i * 0.12, 0.1, 31 - i, "#7fb7e6");
  k.mark("screen", u0, u1, 0.1, 11, 36);
  return done(k);
}

// ---------------------------------------------------------------- games

function pingPong(w: number, h: number): SpriteArt {
  const k = mk(w, h, 30);
  const hw = w / 2, hh = h / 2;
  for (const [u, v] of [[-hw + 0.2, -hh + 0.15], [hw - 0.2, -hh + 0.15], [-hw + 0.2, hh - 0.15], [hw - 0.2, hh - 0.15]] as const) {
    k.box(u - 0.05, u + 0.05, v - 0.05, v + 0.05, 0, 11, solid("#2a2d33"));
  }
  k.box(-hw + 0.08, hw - 0.08, -hh + 0.08, hh - 0.08, 11, 14, S("#2f7d5b", "#245f46", "#1c4a37"), true);
  // court lines
  k.top(-hw + 0.1, hw - 0.1, -hh + 0.1, -hh + 0.13, 14, "#dff3e6");
  k.top(-hw + 0.1, hw - 0.1, hh - 0.13, hh - 0.1, 14, "#dff3e6");
  k.top(-hw + 0.1, -hw + 0.13, -hh + 0.1, hh - 0.1, 14, "#dff3e6");
  k.top(hw - 0.13, hw - 0.1, -hh + 0.1, hh - 0.1, 14, "#dff3e6");
  k.top(-0.015, 0.015, -hh + 0.1, hh - 0.1, 14, "#dff3e6");
  // net across the middle
  k.box(-0.025, 0.025, -hh + 0.04, hh - 0.04, 14, 19, S("#e9eef2", "#cfd6dc", "#aeb7bf"));
  k.box(-0.04, 0.04, -hh + 0.02, -hh + 0.1, 14, 20, solid("#2a2d33"));
  k.box(-0.04, 0.04, hh - 0.1, hh - 0.02, 14, 20, solid("#2a2d33"));
  // paddles at each end and a ball
  k.box(-hw + 0.3, -hw + 0.5, 0.15, 0.35, 14, 15, S("#d9342b", "#b02a22", "#8a2019"));
  k.box(hw - 0.5, hw - 0.3, -0.35, -0.15, 14, 15, S("#2b6fd1", "#2358a6", "#1a4382"));
  k.dot(0.3, 0.2, 15, "#fffdf2");
  return done(k);
}

function arcade(w: number, h: number): SpriteArt {
  const k = mk(w, h, 52);
  const body = "#5a2f8a", trim = "#e04bd0";
  k.box(-0.27, 0.27, -0.3, 0.3, 0, 15, solid(body), true);
  k.box(-0.27, 0.27, -0.08, 0.34, 15, 18, lit(shade(body, 1.2)), true); // control deck
  k.box(-0.27, 0.27, -0.3, -0.08, 18, 41, solid(shade(body, 0.9)), true);
  k.box(-0.27, 0.27, -0.3, 0.0, 41, 47, solid(trim), true); // marquee
  k.line(-0.2, 0.2, 0.0, 43, "#fff6a8");
  // screen with bezel
  k.face(-0.21, 0.21, -0.08, 21, 38, "#0f1424");
  k.screen(-0.17, 0.17, -0.08, 23, 36, "#1c5f7a");
  k.mark("screen", -0.17, 0.17, -0.08, 23, 36);
  // joystick and buttons on the deck
  k.box(-0.12, -0.08, 0.1, 0.14, 18, 22, solid("#c0392b"));
  k.dot(0.04, 0.16, 18, "#f2d04b");
  k.dot(0.12, 0.2, 18, "#4bd2f2");
  k.dot(0.0, 0.24, 18, "#7bd24b");
  k.line(-0.24, 0.24, 0.34, 15, trim);
  return done(k);
}

function foosball(w: number, h: number): SpriteArt {
  const k = mk(w, h, 24);
  const hw = w / 2, hh = h / 2;
  for (const [u, v] of [[-hw + 0.15, -hh + 0.12], [hw - 0.15, -hh + 0.12], [-hw + 0.15, hh - 0.12], [hw - 0.15, hh - 0.12]] as const) {
    k.box(u - 0.04, u + 0.04, v - 0.04, v + 0.04, 0, 10, solid("#3a2a1c"));
  }
  k.box(-hw + 0.06, hw - 0.06, -hh + 0.08, hh - 0.08, 10, 16, solid("#a4672f"), true);
  k.top(-hw + 0.12, hw - 0.12, -hh + 0.14, hh - 0.14, 16, "#3a8f4f");
  k.top(-0.015, 0.015, -hh + 0.14, hh - 0.14, 16, "#dff3e6");
  // rods across the table with handles, and a few players
  const rods = [-0.7, -0.35, 0.35, 0.7].map((f) => f * hw);
  rods.forEach((u, i) => {
    k.box(u - 0.015, u + 0.015, -hh + 0.02, hh + 0.14, 18, 19, solid("#c9ced6"));
    k.box(u - 0.04, u + 0.04, hh + 0.14, hh + 0.28, 17, 21, solid(i < 2 ? "#d9342b" : "#2b6fd1"), true);
    for (const v of [-0.16, 0.16]) k.box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, 16, 21, solid(i < 2 ? "#d9342b" : "#2b6fd1"));
  });
  k.dot(0.1, 0.05, 16, "#fffdf2");
  return done(k);
}

// ---------------------------------------------------------------- kitchenette

function coffeeMachine(w: number, h: number): SpriteArt {
  const k = mk(w, h, 38);
  k.box(-0.42, 0.42, -0.4, 0.4, 0, 13, lit("#d8d2c2"), true);
  k.face(-0.36, -0.02, 0.4, 2, 11, shade("#d8d2c2", 0.7));
  k.face(0.02, 0.36, 0.4, 2, 11, shade("#d8d2c2", 0.7));
  k.box(-0.42, 0.42, -0.42, 0.42, 13, 14, solid("#8a7a5a"), true);
  k.box(-0.24, 0.24, -0.3, 0.2, 14, 31, solid("#3b3d44"), true);
  k.box(-0.2, 0.2, 0.2, 0.3, 24, 31, solid("#2a2c32"));
  k.screen(-0.14, 0.14, 0.2, 26, 29, "#e9a23b");
  k.face(-0.12, 0.12, 0.2, 15, 21, "#17181c");
  k.box(-0.08, 0.08, 0.04, 0.2, 14, 17, S("#f7f4ec", "#e0dccf", "#c7c2b3"), true); // mug under the spout
  k.dot(0.17, 0.28, 27, "#7bd24b");
  return done(k);
}

function vending(w: number, h: number): SpriteArt {
  const k = mk(w, h, 48);
  const hw = w / 2;
  k.box(-hw + 0.05, hw - 0.05, -0.4, 0.4, 0, 44, solid("#c0392b"), true);
  k.box(-hw + 0.05, hw - 0.05, -0.4, 0.4, 44, 46, lit("#e8e2d0"), true);
  // glass window with rows of products
  const gu0 = -hw + 0.14, gu1 = 0.2;
  k.face(gu0, gu1, 0.4, 12, 40, "#16222c");
  const colours = ["#f2b84b", "#4bd2f2", "#e05a8a", "#7bd24b", "#f2f2f2"];
  for (let row = 0; row < 4; row++) {
    const z = 15 + row * 6.5;
    for (let c = 0; c < 6; c++) {
      const u = gu0 + 0.06 + c * ((gu1 - gu0 - 0.1) / 6);
      k.face(u, u + 0.09, 0.4, z, z + 3, colours[(row * 3 + c) % colours.length] as string);
    }
    k.line(gu0, gu1, 0.4, z - 1, "#8a949f");
  }
  // keypad, coin slot and dispenser
  k.face(0.3, hw - 0.14, 0.4, 24, 38, "#2a2d33");
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) k.dot(0.4 + c * 0.14, 0.4, 34 - r * 3, "#dcdcdc");
  k.face(0.42, 0.62, 0.4, 16, 21, "#f2d04b");
  k.face(gu0 + 0.05, gu0 + 0.55, 0.4, 3, 9, "#0e0f12");
  return done(k);
}

function fridge(w: number, h: number): SpriteArt {
  const k = mk(w, h, 44);
  k.box(-0.38, 0.38, -0.38, 0.38, 0, 42, lit("#dfe4e8"), true);
  k.line(-0.38, 0.38, 0.38, 27, "#8a949f");
  k.box(-0.3, -0.26, 0.38, 0.42, 29, 38, solid("#4a4f58"));
  k.box(-0.3, -0.26, 0.38, 0.42, 10, 23, solid("#4a4f58"));
  // magnets and a note
  k.face(0.02, 0.2, 0.38, 20, 28, "#f7f4ec");
  k.dot(0.08, 0.38, 24, "#d9342b");
  k.dot(0.14, 0.38, 22, "#2b6fd1");
  return done(k);
}

function reception(w: number, h: number): SpriteArt {
  const k = mk(w, h, 36);
  const hw = w / 2;
  k.box(-hw + 0.04, hw - 0.04, -0.4, 0.4, 0, 12, solid("#6b4528"), true);
  for (let i = 0; i <= w * 2; i++) {
    const u = -hw + 0.04 + i * ((w - 0.08) / (w * 2));
    k.face(u, Math.min(u + 0.05, hw - 0.04), 0.4, 1, 11, "#553620");
  }
  k.box(-hw, hw, -0.45, 0.5, 12, 15, lit("#a37048"), true); // counter top
  k.face(-0.5, 0.5, 0.4, 5, 9, "#d4a84b"); // brass plate
  // items on the counter: monitor (back view), phone, bell, pen cup
  k.box(-hw + 0.5, -hw + 0.9, -0.2, -0.1, 15, 29, solid("#2a2d33"), true);
  k.box(-hw + 0.64, -hw + 0.76, -0.1, 0.0, 15, 18, solid("#2a2d33"));
  k.box(hw - 0.8, hw - 0.5, -0.1, 0.15, 15, 18, solid("#3b3f48"), true);
  k.prism(0.4, 0.15, 0.1, 15, 18, { top: "#e6c04b", front: "#c9a43b", side: "#a98a2f" });
  k.box(-0.35, -0.25, 0.05, 0.15, 15, 19, S("#e8e2d0", "#c8c2b0", "#a8a290"), true);
  return done(k);
}

// ---------------------------------------------------------------- old tech and boards

function whiteboard(w: number, h: number, wall: boolean): SpriteArt {
  const lift = wall ? 12 : 8;
  const k = mk(w, h, lift + 34);
  const hw = w / 2;
  const v0 = -h / 2 + 0.04, v1 = v0 + 0.1;
  if (!wall) {
    for (const u of [-hw + 0.2, hw - 0.3]) k.box(u, u + 0.1, v0 - 0.04, v1 + 0.08, 0, lift, solid("#8a949f"));
  }
  k.box(-hw + 0.04, hw - 0.04, v0, v1, lift, lift + 30, solid("#b9c2cb"), true);
  const fz0 = lift + 2, fz1 = lift + 28;
  k.face(-hw + 0.08, hw - 0.08, v1, fz0, fz1, "#f4f6f7");
  // marker scribbles: a diagram on the left, bullets in the middle
  const ink = ["#2b6fd1", "#d9342b", "#2f8f4f"];
  for (let i = 0; i < 3; i++) k.line(-hw + 0.2, -hw + 0.7 + i * 0.12, v1, fz1 - 4 - i * 4, ink[i] as string);
  k.line(-hw + 0.15, -hw + 0.5, v1, fz0 + 6, "#2b6fd1");
  for (let i = 0; i < 4; i++) k.line(-0.2, 0.3 + (i % 2) * 0.2, v1, fz1 - 5 - i * 4, "#555d66");
  // score panel on the right
  const su1 = hw - 0.14, su0 = su1 - 0.8;
  k.face(su0, su1, v1, fz0 + 3, fz1 - 3, "#e4edf3");
  k.line(su0, su1, v1, fz1 - 3, "#2b6fd1");
  k.line(su0, su1, v1, fz0 + 3, "#2b6fd1");
  k.mark("score", su0 + 0.03, su1 - 0.03, v1, fz0 + 5, fz1 - 5);
  // marker tray
  k.box(-hw + 0.3, hw - 0.3, v1, v1 + 0.07, lift, lift + 1, solid("#8a949f"));
  k.dot(-hw + 0.5, v1 + 0.04, lift + 1, "#d9342b");
  k.dot(-hw + 0.6, v1 + 0.04, lift + 1, "#2b6fd1");
  return done(k);
}

function corkBoard(w: number, h: number, wall: boolean): SpriteArt {
  const lift = wall ? 14 : 8;
  const k = mk(w, h, lift + 28);
  const hw = w / 2;
  const v0 = -h / 2 + 0.04, v1 = v0 + 0.1;
  if (!wall) {
    for (const u of [-hw + 0.2, hw - 0.3]) k.box(u, u + 0.1, v0 - 0.04, v1 + 0.08, 0, lift, solid("#6b4528"));
  }
  k.box(-hw + 0.04, hw - 0.04, v0, v1, lift, lift + 26, solid("#6b4528"), true);
  const z0 = lift + 2, z1 = lift + 24;
  k.face(-hw + 0.08, hw - 0.08, v1, z0, z1, "#b98a52");
  // cork speckle
  for (let i = 0; i < 26 * w; i++) {
    const u = -hw + 0.1 + ((i * 37) % 97) / 97 * (w - 0.2);
    k.dot(u, v1, z0 + ((i * 53) % 29) / 29 * (z1 - z0), i % 2 ? "#a47a45" : "#cc9d63");
  }
  // sticky notes on a grid, each with a pin; pin positions are exported as the `notes` points
  const colours = ["#f7e26b", "#f08fb0", "#7ec8f2", "#9be08a", "#f7b25b"];
  const cols = Math.max(2, Math.round(w * 2.5));
  const cell = (w - 0.3) / cols;
  for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) {
    const u0 = -hw + 0.15 + c * cell + 0.02 + (r === 1 ? 0.04 : 0), z = z1 - 8 - r * 9;
    k.face(u0, u0 + cell - 0.07, v1, z, z + 6, colours[(r * 3 + c * 2) % colours.length] as string);
    k.dot(u0 + (cell - 0.07) / 2, v1, z + 5, "#d9342b");
    k.point("notes", u0 + (cell - 0.07) / 2, v1, z + 3);
  }
  k.mark("board", -hw + 0.08, hw - 0.08, v1, z0, z1);
  return done(k);
}

function copier(w: number, h: number): SpriteArt {
  const k = mk(w, h, 30);
  const hw = w / 2;
  k.box(-hw + 0.06, hw - 0.06, -0.38, 0.38, 0, 12, lit("#d9d3bf"), true);
  k.box(-hw + 0.06, hw - 0.06, -0.38, 0.38, 12, 17, lit("#a8a28d"), true);
  k.top(-hw + 0.16, hw - 0.5, -0.28, 0.28, 17, "#9fc3d4"); // scanner glass
  k.box(hw - 0.46, hw - 0.1, 0.05, 0.36, 17, 20, solid("#3b3f48"), true); // control panel
  k.dot(hw - 0.38, 0.3, 20, "#7bd24b");
  k.dot(hw - 0.3, 0.3, 20, "#e9a23b");
  k.face(-hw + 0.2, hw - 0.3, 0.38, 2, 8, "#8a846f"); // paper tray
  k.face(-hw + 0.3, -hw + 1.0, 0.38, 4, 6, "#f7f4ec"); // sheet sticking out
  k.face(hw - 0.9, hw - 0.7, 0.38, 14, 16, "#3b3f48");
  return done(k);
}

function printer(w: number, h: number): SpriteArt {
  const k = mk(w, h, 34);
  // dot-matrix printer on a small grey cabinet: wide beige body, green-bar paper feeding up and out
  k.box(-0.36, 0.36, -0.28, 0.28, 0, 9, lit("#9aa1ab"), true);
  k.face(-0.28, 0.28, 0.28, 2, 7, "#6c727c");
  k.box(-0.4, 0.4, -0.3, 0.3, 9, 15, lit("#d7d0bc"), true);
  k.top(-0.3, 0.3, -0.12, 0.2, 15, "#a8a28d");
  k.face(-0.34, 0.34, 0.3, 10, 12, "#3b3f48");
  k.dot(0.3, 0.3, 13, "#7bd24b");
  k.box(-0.28, 0.28, -0.26, -0.22, 15, 27, S("#f7f4ec", "#f7f4ec", "#d9d4c2"), true);
  for (let z = 17; z < 27; z += 3) k.line(-0.27, 0.27, -0.22, z, "#7fcf8f");
  k.box(-0.28, 0.28, 0.22, 0.46, 8, 9, S("#f7f4ec", "#d9d4c2", "#c7c2b3"));
  return done(k);
}

function crt(w: number, h: number): SpriteArt {
  const k = mk(w, h, 34);
  for (const [u, v] of [[-0.36, -0.26], [0.36, -0.26], [-0.36, 0.26], [0.36, 0.26]] as const) k.box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, 0, 9, solid("#6c727c"));
  k.box(-0.42, 0.42, -0.34, 0.34, 9, 11, lit("#a8814f"), true);
  const beige = "#cfc7a8";
  k.box(-0.22, 0.22, -0.3, -0.08, 12, 24, solid(shade(beige, 0.9)), true); // rear hump
  k.box(-0.3, 0.3, -0.12, 0.14, 11, 27, lit(beige), true); // front shell
  k.face(-0.25, 0.25, 0.14, 13, 25, "#1a2420");
  k.screen(-0.21, 0.21, 0.14, 15, 24, "#3cae7a");
  for (let z = 16; z < 24; z += 2) k.line(-0.2, 0.2, 0.14, z, "#2c8a5f");
  k.mark("screen", -0.21, 0.21, 0.14, 15, 24);
  k.dot(0.24, 0.14, 12, "#7bd24b");
  k.box(-0.24, 0.24, 0.18, 0.32, 11, 12, lit("#d9d3bf"), true); // keyboard
  return done(k);
}

function tower(w: number, h: number): SpriteArt {
  const k = mk(w, h, 34);
  const beige = "#cfc7a8";
  k.box(-0.24, 0.24, -0.32, 0.32, 0, 28, lit(beige), true);
  // 5.25 inch bays, floppy slot, power button and LEDs
  k.face(-0.18, 0.18, 0.32, 20, 25, shade(beige, 0.72));
  k.face(-0.18, 0.18, 0.32, 14, 19, shade(beige, 0.72));
  k.face(-0.16, 0.16, 0.32, 9, 11, "#17181c");
  k.face(-0.08, 0.08, 0.32, 21, 22, "#17181c");
  k.dot(-0.15, 0.32, 6, "#7bd24b");
  k.dot(-0.07, 0.32, 6, "#e9a23b");
  k.box(0.04, 0.14, 0.32, 0.34, 4, 8, solid("#4a4f58"));
  k.line(-0.2, 0.2, 0.32, 2, shade(beige, 0.6));
  return done(k);
}

/** Glass server closet: `w` racks in a row behind a glass front. The LEDs are named points (`leds`) painted dim; callers light them. */
function serverCloset(w: number, h: number): SpriteArt {
  const k = mk(w, h, 50);
  const hw = w / 2;
  k.box(-hw, hw, -0.46, 0.46, 0, 3, solid("#4a4f58"), true);
  for (let i = 0; i < w; i++) {
    const u0 = -hw + i + 0.06, u1 = -hw + i + 0.94;
    k.box(u0, u1, -0.4, 0.34, 3, 42, solid("#23262d"), true);
    k.face(u0 + 0.05, u1 - 0.05, 0.34, 5, 40, "#181a1f");
    for (let r = 0; r < 7; r++) {
      const z = 7 + r * 5;
      k.face(u0 + 0.08, u1 - 0.08, 0.34, z, z + 3, r % 3 === 0 ? "#3b4252" : "#2c313c");
      const lu = u0 + 0.14;
      k.dot(lu, 0.34, z + 1, "#2f4a3a");
      k.dot(lu + 0.07, 0.34, z + 1, "#4a3a2a");
      k.point("leds", lu, 0.34, z + 1);
      k.point("leds", lu + 0.07, 0.34, z + 1);
    }
  }
  // glass frame: posts at every tile line, top rail and roof
  for (let i = 0; i <= w; i++) k.box(-hw + i - 0.03, -hw + i + 0.03, 0.4, 0.46, 0, 44, solid("#8a949f"), true);
  k.box(-hw, hw, -0.46, 0.46, 44, 47, lit("#8a949f"), true);
  k.box(-hw, hw, 0.4, 0.46, 3, 5, solid("#8a949f"));
  for (let i = 0; i < w; i++) {
    k.dot(-hw + i + 0.2, 0.46, 36, "#cfe9f2");
    k.dot(-hw + i + 0.24, 0.46, 34, "#cfe9f2");
    k.dot(-hw + i + 0.28, 0.46, 32, "#cfe9f2");
  }
  return done(k);
}

function cables(w: number, h: number): SpriteArt {
  const k = mk(w, h, 8);
  const cols = ["#2a2d33", "#2b6fd1", "#d9342b", "#e9e4d2", "#f2b84b"];
  // a loose tangle of flat runs and bends on the floor, a few crossing over each other
  const runs: Array<[number, number, number, number, number]> = [
    [-0.45, 0.2, -0.3, -0.2, 0], [0.1, 0.2, -0.3, 0.1, 0], [-0.3, 0.2, 0.0, 0.1, 1], [-0.3, -0.2, -0.1, 0.4, 1],
    [-0.45, -0.05, 0.28, 0.38, 2], [0.2, 0.45, -0.05, 0.05, 3], [-0.1, 0.0, -0.2, 0.3, 3], [0.2, 0.3, 0.1, 0.4, 4],
    [0.25, 0.45, 0.3, 0.4, 2], [-0.4, -0.3, -0.35, 0.05, 4],
  ];
  runs.forEach(([u0, u1, v0, v1, c], i) => {
    const col = cols[c] as string;
    const st = S(shade(col, 1.15), col, shade(col, 0.7));
    if (u1 - u0 > v1 - v0) k.box(u0, u1, v0, v0 + 0.08, 0, 1 + (i % 3), st);
    else k.box(u0, u0 + 0.08, v0, v1, 0, 1 + (i % 3), st);
  });
  k.box(0.38, 0.5, -0.12, 0.0, 0, 3, solid("#6c727c"), true);
  k.box(-0.5, -0.38, 0.3, 0.42, 0, 3, solid("#6c727c"), true);
  return done(k);
}

function inTray(w: number, h: number): SpriteArt {
  const k = mk(w, h, 40);
  for (const [u, v] of [[-0.3, -0.22], [0.3, -0.22], [-0.3, 0.22], [0.3, 0.22]] as const) k.box(u - 0.04, u + 0.04, v - 0.04, v + 0.04, 0, 12, solid("#3a2a1c"));
  k.box(-0.38, 0.38, -0.3, 0.3, 12, 14, lit("#8a6a45"), true);
  // three stacked wire trays, each overflowing with paper
  for (let i = 0; i < 3; i++) {
    const z = 14 + i * 8;
    k.box(-0.28, 0.28, -0.22, 0.22, z, z + 3, solid("#3b3f48"), true);
    const j = (i * 0.07) - 0.07;
    k.box(-0.24 + j, 0.2 + j, -0.18, 0.18, z + 3, z + 7, S("#fbfaf4", "#e0dccf", "#c7c2b3"), true);
    k.box(-0.1 - j, 0.34 - j, -0.12, 0.1, z + 5, z + 6, S("#f7e26b", "#d9c24b", "#b39f3b"));
  }
  k.dot(0.0, 0.22, 36, "#d9342b");
  return done(k);
}

function rotaryPhone(w: number, h: number): SpriteArt {
  const k = mk(w, h, 30);
  k.prism(0, 0, 0.3, 0, 10, { top: "#a8814f", front: "#8a6a45", side: "#6b4f31" }, true);
  k.prism(0, 0, 0.34, 10, 12, { top: "#bf9561", front: "#a07548", side: "#7d5b38" });
  const red = "#b9342c";
  k.box(-0.2, 0.2, -0.16, 0.16, 12, 17, lit(red), true);
  k.box(-0.24, 0.24, -0.06, 0.06, 17, 19, lit(shade(red, 0.9)), true); // handset
  k.box(-0.26, -0.16, -0.08, 0.08, 15, 21, solid(red), true);
  k.box(0.16, 0.26, -0.08, 0.08, 15, 21, solid(red), true);
  k.face(-0.1, 0.1, 0.16, 12, 16, "#f4efe0"); // dial
  k.dot(0.0, 0.16, 14, "#2a2d33");
  return done(k);
}

// ---------------------------------------------------------------- storage and greenery
// These replace per-tile hand sprites: tiling a 1-tile sprite along a multi-tile placement left seams where the
// next tile's art did not line up with (or cover) the previous one. One sprite per placement has no seams.

/** Deterministic 0..1 sequence for book sizes and colours. */
function seq(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

/** Bookshelf along u, back against -v: one bay per tile, four shelves of mixed books facing +v. */
function bookshelf(w: number, h: number): SpriteArt {
  const k = mk(w, h, 54);
  const hw = w / 2, hh = h / 2;
  const wood = "#8a5a32";
  const v0 = hh - 0.5, v1 = hh - 0.04;
  k.box(-hw + 0.03, hw - 0.03, v0, v1, 0, 50, lit(wood), true);
  const books = ["#c0504d", "#3f8fb5", "#e0b13a", "#6d8b4a", "#8a6fb5", "#d9d4c2", "#3fa6a0", "#b5623d"];
  const r = seq(w * 31 + 7);
  const shelves: [number, number][] = [[3, 13], [15, 25], [27, 37], [39, 48]];
  for (let bay = 0; bay < w; bay++) {
    const u0 = -hw + bay + 0.1, u1 = -hw + bay + 0.9;
    for (const [z0, z1] of shelves) {
      k.face(u0, u1, v1, z0, z1, "#3b2617");
      let u = u0 + 0.02;
      while (u < u1 - 0.05) {
        const bw = 0.05 + r() * 0.05;
        const top = z0 + 5 + Math.floor(r() * (z1 - z0 - 5));
        if (r() > 0.12) k.face(u, Math.min(u1 - 0.02, u + bw), v1, z0, top, books[Math.floor(r() * books.length)] as string);
        u += bw + 0.012;
      }
    }
    if (bay > 0) k.face(-hw + bay - 0.03, -hw + bay + 0.03, v1, 0, 50, shade(wood, 0.8));
  }
  return done(k);
}

/** A row of two-drawer-wide filing cabinets, one per tile, drawers facing +v. Drawn left to right so each covers the one behind. */
function filing(w: number, h: number): SpriteArt {
  const k = mk(w, h, 40);
  const hw = w / 2, hh = h / 2;
  const steel = S("#e4e7ee", "#c3c7d1", "#9a9fab");
  const v0 = hh - 0.62, v1 = hh - 0.06;
  for (let i = 0; i < w; i++) {
    const u0 = -hw + i + 0.06, u1 = -hw + i + 0.94;
    k.box(u0, u1, v0, v1, 0, 36, steel, true);
    for (const z of [9, 18, 27]) k.line(u0 + 0.03, u1 - 0.03, v1, z, "#7d828e");
    for (const z of [5, 14, 23, 32]) k.face((u0 + u1) / 2 - 0.1, (u0 + u1) / 2 + 0.1, v1, z, z + 1, "#d4a531");
  }
  return done(k);
}

/** Potted plant: terracotta pot, then three tiers of foliage. */
function plant(): SpriteArt {
  const k = mk(1, 1, 44);
  const pot = { top: "#c9764c", front: "#b5623d", side: "#8a4529" };
  k.prism(0, 0, 0.2, 0, 10, pot, true);
  k.prism(0, 0, 0.23, 10, 12, { top: "#4a3020", front: "#c9764c", side: "#9a5434" }, true);
  k.box(-0.03, 0.03, -0.03, 0.03, 12, 16, solid("#5a3d22"));
  const leaf = (c: string): { top: string; front: string; side: string } => ({ top: shade(c, 1.12), front: c, side: shade(c, 0.72) });
  k.prism(0, 0, 0.42, 15, 25, leaf("#4f9d58"), true);
  k.prism(0.02, -0.02, 0.33, 25, 33, leaf("#5aae63"), true);
  k.prism(0.04, -0.04, 0.2, 33, 39, leaf("#6fc277"), true);
  for (const [u, v, z] of [[-0.2, 0.3, 22], [0.25, 0.2, 19], [0.05, 0.32, 29], [-0.1, 0.2, 36], [0.3, -0.1, 27]] as const) k.dot(u, v, z, "#8fdc8f");
  return done(k);
}

type Gen = (w: number, h: number, wall: boolean) => SpriteArt;

const GENERATORS: Partial<Record<FurnitureKind, Gen>> = {
  coffeeTable: coffeeTable,
  tv,
  pingPong,
  arcade,
  foosball,
  coffeeMachine,
  vending,
  fridge,
  reception,
  whiteboard,
  corkBoard,
  copier,
  printer,
  crt,
  tower,
  server: serverCloset,
  cables,
  inTray,
  rotaryPhone,
  bookshelf,
  filing,
  plant,
};

const cache = new Map<string, SpriteArt | null>();

/** Kit art for a prop kind on a w x h footprint (`wall` when it sits against the back wall); undefined when the kind has no generator. */
export function propArt(kind: FurnitureKind, w: number, h: number, wall: boolean): SpriteArt | undefined {
  const gen = GENERATORS[kind];
  if (!gen) return undefined;
  const key = `${kind}:${w}x${h}:${wall ? 1 : 0}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    hit = gen(w, h, wall);
    cache.set(key, hit);
  }
  return hit ?? undefined;
}

/** Kinds that have kit art (everything else falls back to a placeholder box). */
export const PROP_KINDS: ReadonlySet<FurnitureKind> = new Set(Object.keys(GENERATORS) as FurnitureKind[]);

/** Pixel on a prop's area: cell (i, j) of `area` drawn from the projected anchor (sx, sy). */
export function areaPixel(area: { x: number; y: number; skew: number }, sx: number, sy: number, i: number, j: number): { x: number; y: number } {
  return { x: sx + area.x + i, y: sy + area.y + j + Math.floor(i * area.skew) };
}
