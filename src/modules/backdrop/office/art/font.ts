import type { Palette } from "../pixel";
import { sprite, type Sprite } from "../pixel";
import { PAPER_TAG } from "./palette";

/** 3x5 bitmap glyphs (A-Z 0-9 - _ . #). Rows top to bottom. */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: [".#.", "#.#", "###", "#.#", "#.#"],
  B: ["##.", "#.#", "##.", "#.#", "##."],
  C: [".##", "#..", "#..", "#..", ".##"],
  D: ["##.", "#.#", "#.#", "#.#", "##."],
  E: ["###", "#..", "##.", "#..", "###"],
  F: ["###", "#..", "##.", "#..", "#.."],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  J: ["..#", "..#", "..#", "#.#", ".#."],
  K: ["#.#", "#.#", "##.", "#.#", "#.#"],
  L: ["#..", "#..", "#..", "#..", "###"],
  M: ["#.#", "###", "###", "#.#", "#.#"],
  N: ["##.", "#.#", "#.#", "#.#", "#.#"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."],
  P: ["##.", "#.#", "##.", "#..", "#.."],
  Q: [".#.", "#.#", "#.#", "##.", ".##"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  V: ["#.#", "#.#", "#.#", "#.#", ".#."],
  W: ["#.#", "#.#", "###", "###", "#.#"],
  X: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  Y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  Z: ["###", "..#", ".#.", "#..", "###"],
  "0": [".#.", "#.#", "#.#", "#.#", ".#."],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["##.", "..#", ".#.", "#..", "###"],
  "3": ["##.", "..#", ".#.", "..#", "##."],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "##.", "..#", "##."],
  "6": [".##", "#..", "##.", "#.#", ".#."],
  "7": ["###", "..#", ".#.", ".#.", ".#."],
  "8": [".#.", "#.#", ".#.", "#.#", ".#."],
  "9": [".#.", "#.#", ".##", "..#", "##."],
  "-": ["...", "...", "###", "...", "..."],
  _: ["...", "...", "...", "...", "###"],
  ".": ["...", "...", "...", "...", ".#."],
  "#": ["#.#", "###", "#.#", "###", "#.#"],
};

/** Name tag: upper-cased text on a dark plate, 1 px padding, square-cornered. Max 12 chars. */
export function nameTagRows(name: string): string[] {
  const text = [...name.toUpperCase().replace(/[^A-Z0-9\-_.#]/g, "").slice(0, 12)];
  const glyphs = text.map((c) => GLYPHS[c] ?? GLYPHS["."] ?? []);
  const textW = Math.max(1, glyphs.length * 4 - 1);
  const w = textW + 4;
  const h = 7;
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) {
      const edgeCut = (y === 0 || y === h - 1) && (x === 0 || x === w - 1);
      if (edgeCut) { row += "."; continue; }
      const gy = y - 1, gx = x - 2;
      let ink = false;
      if (gy >= 0 && gy < 5 && gx >= 0 && gx < textW) {
        const gi = Math.floor(gx / 4), cx = gx % 4;
        ink = cx < 3 && glyphs[gi]?.[gy]?.[cx] === "#";
      }
      row += ink ? "i" : "p";
    }
    rows.push(row);
  }
  return rows;
}

export const TAG_PAL: Palette = { p: PAPER_TAG.plate, i: PAPER_TAG.ink };

/** Bitmap glyph sprite for debugging and tests. */
export function textSprite(text: string, palette: Palette = TAG_PAL): Sprite {
  return sprite(nameTagRows(text), palette);
}
