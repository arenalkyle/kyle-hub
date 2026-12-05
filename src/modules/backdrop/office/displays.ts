import type { CcSnapshot } from "../../../core/domain/ccData";
import { sparkColumns } from "../../../core/domain/spark";
import { GLYPHS } from "./art/font";
import type { Area } from "./art/furniture";
import { areaPixel } from "./art/propgen";

// In-room displays (26.2): the TV spend chart, the whiteboard brain score and the cork-board sticky-note counts.
// They are drawn every frame into the prop's own surfaces (never baked), only for entries in view, from a small
// `Displays` value that the scene refreshes whenever ccData publishes. Pure helpers are unit-tested.

type G = CanvasRenderingContext2D;

export interface Displays {
  /** 30-day daily spend, oldest first, today last. */
  spend?: number[];
  /** Brain health 0..100. */
  brainScore?: number;
  notes?: { triage: number; queue: number; needs: number };
}

export const displaysFrom = (s: CcSnapshot | undefined): Displays => ({
  ...(s?.spend ? { spend: s.spend.daily } : {}),
  ...(s?.brain?.score !== undefined ? { brainScore: s.brain.score } : {}),
  ...(s?.queue ? { notes: { triage: s.queue.triage, queue: s.queue.queue, needs: s.queue.needsYou } } : {}),
});

/** Server LED blink-rate multiplier from CPU load (0..100): calm 0.5 up to a frantic 4. */
export const ledRateFromCpu = (cpu: number): number => 0.5 + (Math.min(100, Math.max(0, cpu)) / 100) * 3.5;

/** Plain 3x5 digits for the displays (the name-tag font's 0 and 8 are diamonds, which read badly on a skewed face). */
const DIGITS: Readonly<Record<string, readonly string[]>> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", "###", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", "..#", "..#"],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
};

/** Cells (column, row) of a string in the 3x5 pixel font, 4 px advance; unknown characters are skipped. */
export function textCells(text: string): { i: number; j: number }[] {
  const out: { i: number; j: number }[] = [];
  [...text.toUpperCase()].forEach((ch, n) => {
    const rows = DIGITS[ch] ?? GLYPHS[ch];
    if (!rows) return;
    rows.forEach((row, j) => {
      for (let c = 0; c < 3; c++) if (row[c] === "#") out.push({ i: n * 4 + c, j });
    });
  });
  return out;
}

/** Width of `text` in the pixel font (no trailing gap). */
export const textWidth = (text: string): number => Math.max(0, text.length * 4 - 1);

/** Health colour: green from 80, amber from 50, red below. */
export const scoreColour = (score: number): string => (score >= 80 ? "#2f9f4f" : score >= 50 ? "#e0a63a" : "#d9342b");

function text(g: G, a: Area, sx: number, sy: number, s: string, i0: number, j0: number, colour: string): void {
  g.fillStyle = colour;
  for (const c of textCells(s)) {
    const i = i0 + c.i, j = j0 + c.j;
    if (i < 0 || j < 0 || i >= a.w || j >= a.h) continue;
    const p = areaPixel(a, sx, sy, i, j);
    g.fillRect(p.x, p.y, 1, 1);
  }
}

/** TV chart windows: the first lounge TV shows the last 7 days, the second the last 30. */
export const TV_WINDOWS = [7, 30] as const;
/** One TV animation loop: the line sweeps in left to right, then holds with today's point blinking. */
export const TV_CYCLE_MS = 12000;
const TV_SWEEP_MS = 2500;

/** How many chart columns are drawn at `now` (0..n): the sweep-in, then all of them. */
export function sweepColumns(n: number, now: number, phase = 0): number {
  const t = (((now + phase) % TV_CYCLE_MS) + TV_CYCLE_MS) % TV_CYCLE_MS;
  return t >= TV_SWEEP_MS ? n : Math.min(n, Math.floor((t / TV_SWEEP_MS) * (n + 1)));
}

/**
 * TV: dark screen, a "7D"/"30D" label and the daily spend of the last `days` as a line over a filled area.
 * The line sweeps in on a loop and today's point blinks, so the screen visibly updates; `daily` undefined shows "NO DATA".
 */
export function drawSpendScreen(g: G, a: Area, sx: number, sy: number, daily: readonly number[] | undefined, days: number, now: number, phase = 0): void {
  const top = 7, base = a.h - 2;
  for (let i = 0; i < a.w; i++) {
    const p = areaPixel(a, sx, sy, i, 0);
    g.fillStyle = "#0b2236";
    g.fillRect(p.x, p.y, 1, a.h);
    const q = areaPixel(a, sx, sy, i, base);
    g.fillStyle = "#2b4a66";
    g.fillRect(q.x, q.y, 1, 1);
  }
  text(g, a, sx, sy, `${days}D`, 2, 1, "#6f9fc8");
  if (!daily || daily.length === 0) {
    if (Math.floor(now / 700) % 2 === 0) text(g, a, sx, sy, "NO DATA", Math.max(0, Math.floor((a.w - textWidth("NO DATA")) / 2)), top + 2, "#4f7fa8");
    return;
  }
  const cols = sparkColumns(daily.slice(-days), a.w - 2, base - top);
  const shown = sweepColumns(cols.length, now, phase);
  const blink = Math.floor(now / 500) % 2 === 0;
  let prev: number | undefined;
  for (let k = 0; k < shown; k++) {
    const h = cols[k] as number;
    const i = k + 1;
    const p = areaPixel(a, sx, sy, i, base - h);
    if (h > 1) {
      g.fillStyle = "#16486f";
      g.fillRect(p.x, p.y + 1, 1, h - 1);
    }
    // join to the previous point so steep days read as a line, not separate dots
    if (prev !== undefined && Math.abs(prev - h) > 1) {
      const lo = Math.min(prev, h), hi = Math.max(prev, h);
      const q = areaPixel(a, sx, sy, i, base - hi);
      g.fillStyle = "#5fc4ea";
      g.fillRect(q.x, q.y, 1, hi - lo);
    }
    prev = h;
    const last = k === cols.length - 1;
    const head = k === shown - 1 && shown < cols.length;
    g.fillStyle = last ? (blink ? "#ffd24b" : "#8fe6ff") : head ? "#ffffff" : "#8fe6ff";
    g.fillRect(p.x, p.y, 1, 1);
  }
}

/** Whiteboard score panel: the brain score in pixel digits over a health bar. */
export function drawBoardScore(g: G, a: Area, sx: number, sy: number, score: number): void {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const label = String(s);
  text(g, a, sx, sy, label, Math.floor((a.w - textWidth(label)) / 2), 2, "#1d4f91");
  const track = a.w - 2, fill = Math.round((track * s) / 100), j = a.h - 5;
  for (let i = 0; i < track; i++) {
    const p = areaPixel(a, sx, sy, 1 + i, j);
    g.fillStyle = i < fill ? scoreColour(s) : "#b9c6d0";
    g.fillRect(p.x, p.y, 1, 2);
  }
}

/** Cork board: the first three sticky notes carry Triage, Queue and Needs-you counts (single digit, `9` when more). */
export function drawNoteCounts(g: G, pins: ReadonlyArray<{ x: number; y: number }>, sx: number, sy: number, n: NonNullable<Displays["notes"]>): void {
  const vals: [number, string][] = [[n.triage, "#2b2b2b"], [n.queue, "#2b2b2b"], [n.needs, n.needs > 0 ? "#b3261e" : "#2b2b2b"]];
  vals.forEach(([v, ink], k) => {
    const pin = pins[k];
    if (!pin) return;
    const a: Area = { x: pin.x - 1, y: pin.y - 2, w: 3, h: 5, skew: 0.5 };
    text(g, a, sx, sy, String(Math.min(9, Math.max(0, v))), 0, 0, ink);
  });
}
