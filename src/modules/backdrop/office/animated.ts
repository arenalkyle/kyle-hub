import type { MatchView } from "../../../core/domain/office";
import type { Area } from "./art/furniture";
import { areaPixel } from "./art/propgen";

// Animated prop surfaces and the ping-pong rally. Drawn every frame from the prop entries (never baked),
// and only for entries inside the view, so they stay cheap.

type G = CanvasRenderingContext2D;

/** Table top height in px above the floor (see propgen `pingPong`). */
const TABLE_Z = 14;
/** One ball flight from a paddle to the other, in ms. */
export const LEG_MS = 650;
const BOUNCE_AT = 0.75;

/** Ball position for a rally: tile coordinates on the table and height in px. Pure, so it is unit-tested. */
export function ballAt(table: { x: number; y: number; w: number; h: number }, m: Pick<MatchView, "startedAt">, now: number): { x: number; y: number; z: number; leg: number } {
  const t = Math.max(0, now - m.startedAt) / LEG_MS;
  const leg = Math.floor(t);
  const f = t - leg;
  const x0 = table.x + 0.05, x1 = table.x + table.w - 0.05;
  const x = leg % 2 === 0 ? x0 + (x1 - x0) * f : x1 - (x1 - x0) * f;
  const y = table.y + table.h / 2 + 0.28 * Math.sin(leg * 1.7 + f);
  // hit near paddle height, over the net, one bounce on the receiver's half, then up to the next paddle
  const z = f < BOUNCE_AT
    ? TABLE_Z + 0.5 + 3.5 * (1 - f / BOUNCE_AT) + 8 * Math.sin((Math.PI * f) / BOUNCE_AT)
    : TABLE_Z + 0.5 + 3.5 * ((f - BOUNCE_AT) / (1 - BOUNCE_AT));
  return { x, y, z, leg };
}

/** Draws the ball (and its shadow on the table) for a match; `proj` maps tile coordinates to base pixels. */
export function drawRally(g: G, m: MatchView, table: { x: number; y: number; w: number; h: number }, now: number, proj: (x: number, y: number) => { sx: number; sy: number }): void {
  const b = ballAt(table, m, now);
  const { sx, sy } = proj(b.x, b.y);
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.fillRect(Math.round(sx) - 1, Math.round(sy - TABLE_Z), 2, 1);
  const px = Math.round(sx) - 1, py = Math.round(sy - b.z) - 1;
  g.fillStyle = "#3a3a40";
  g.fillRect(px - 1, py - 1, 4, 4);
  g.fillStyle = "#fffdf2";
  g.fillRect(px, py, 2, 2);
}

const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x7f4a, 0xc2b2ae35) ^ Math.imul(c + 0x1b87, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 12)) >>> 0;
};

/** Arcade attract loop: scrolling stars, a marching invader pair, a ship with a shot, and "insert coin" blinks. */
export function drawArcadeScreen(g: G, a: Area, sx: number, sy: number, now: number): void {
  const T = Math.floor(now / 160);
  const coin = Math.floor(now / 5000) % 2 === 1 && Math.floor(now / 450) % 2 === 0;
  const shipI = Math.abs((Math.floor(T / 2) % (2 * (a.w - 1))) - (a.w - 1));
  const shift = Math.floor(T / 4) % 2;
  for (let j = 0; j < a.h; j++) {
    for (let i = 0; i < a.w; i++) {
      let col = "#0b1230";
      if ((i * 7 + (j - T) * 5 + 1000) % 11 === 0) col = "#7f95e8";
      if ((j === 2 || j === 4) && (i + shift + j) % 2 === 0) col = j === 2 ? "#e04bd0" : "#5dff9a";
      if (i === shipI && j >= a.h - 2) col = "#fff6a8";
      if (i === shipI && j === a.h - 3 - (T % 5)) col = "#ff7a5a";
      if (coin && j === Math.floor(a.h / 2)) col = "#ffd24b";
      const p = areaPixel(a, sx, sy, i, j);
      g.fillStyle = col;
      g.fillRect(p.x, p.y, 1, 1);
    }
  }
}

/** CRT static: sparse light and dark noise over the green screen and a slow rolling bar. Subtle on purpose. */
export function drawCrtScreen(g: G, a: Area, sx: number, sy: number, now: number): void {
  const frame = Math.floor(now / 90);
  const bar = Math.floor(now / 220) % (a.h + 5);
  for (let j = 0; j < a.h; j++) {
    for (let i = 0; i < a.w; i++) {
      const h = hash(i, j, frame) % 9;
      const col = h === 0 ? "rgba(255,255,255,0.22)" : h === 1 ? "rgba(0,0,0,0.2)" : j === bar ? "rgba(255,255,255,0.08)" : "";
      if (!col) continue;
      const p = areaPixel(a, sx, sy, i, j);
      g.fillStyle = col;
      g.fillRect(p.x, p.y, 1, 1);
    }
  }
}

/** CRT with the static switched off: a flat, dim green screen. */
export function drawCrtOff(g: G, a: Area, sx: number, sy: number, _now: number): void {
  for (let j = 0; j < a.h; j++) {
    for (let i = 0; i < a.w; i++) {
      const p = areaPixel(a, sx, sy, i, j);
      g.fillStyle = "#0c1f14";
      g.fillRect(p.x, p.y, 1, 1);
    }
  }
}
