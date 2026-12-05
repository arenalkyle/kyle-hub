// Character frames added in 24.2, derived from the base frames in characters.ts by row patches:
//   FR   front-facing seated frames (sitA, sitB, sitIdle) for SW-facing seats; the desk or sofa front hides the legs
//   play two paddle-swing frames per view (the paddle itself is a renderer overlay anchored at the hand)
//   drink a mug raised to the mouth
// SW and NW use the SE and NE frames mirrored, as for every other frame.
import { CHAR_ART } from "./characters";

type Edit = readonly [row: number, col: number, text: string];

function patch(rows: readonly string[], edits: readonly Edit[]): string[] {
  const out = [...rows];
  for (const [r, c, t] of edits) {
    const row = out[r];
    if (row === undefined) throw new Error(`frames: row ${r} out of range`);
    out[r] = row.slice(0, c) + t + row.slice(c + t.length);
  }
  return out;
}

const base = (k: string): readonly string[] => {
  const rows = CHAR_ART[k];
  if (!rows) throw new Error(`frames: missing base ${k}`);
  return rows;
};

/** Face shading for a front view: only the outermost shade column stays dark. */
const frontFace = (r: string): string => r.replace(/S+/, (m) => "s".repeat(m.length - 1) + "S");

/** Worker front torso row: both arms at the sides; `mid` is the 6-cell chest (hands go here). */
const wTorso = (mid = "ttttTT"): string => `.otto${mid}otto.`;
const wNeck = "..ooooossooooo..";
const wLegs = ["..obbbbbbbbbbo..", "..obbbbbbbbbbo..", "..obbbboobbbbo..", "..oBBBBooBBBBo..", "...oooo..oooo..."];

function workerFront(chestA: string, chestB: string): string[] {
  const head = base("worker_SE_sitA").slice(0, 13).map(frontFace);
  return [...head, wNeck, wTorso(), wTorso(), wTorso(), wTorso(chestA), wTorso(chestB), wTorso(), ...wLegs, "................", "................", "................"];
}

const iNeck = "..oosLLsoo..";
const iTorso = [".otttLLttto.", ".otttLLttto.", ".otttttttto."];

function internFront(hands: string): string[] {
  const head = base("intern_SE_sitA").slice(0, 10).map(frontFace);
  return [...head, iNeck, ...iTorso, hands, "..obbbbbbo..", "..oBBooBBo..", "..oBBooBBo..", "...oo..oo...", "............", "............"];
}

const frames: Record<string, readonly string[]> = {
  worker_FR_sitA: workerFront("tssttT", "ttttTT"),
  worker_FR_sitB: workerFront("ttttTT", "ttsstT"),
  worker_FR_sitIdle: workerFront("ttttTT", "ttttTT"),
  intern_FR_sitA: internFront(".ottsttstto."),
  intern_FR_sitB: internFront(".otttssttto."),
  intern_FR_sitIdle: internFront(".otttttttto."),
};

for (const view of ["SE", "NE"] as const) {
  // stand-based frames: only the right arm moves, everything else is the standing body
  const w = base(`worker_${view}_stand`);
  frames[`worker_${view}_play0`] = patch(w, [
    [11, 14, "oo"], [12, 13, "oss"], [13, 13, "oss"],
    [17, 12, "o..."], [18, 12, "o..."], [19, 12, "o..."], [20, 12, "o..."],
  ]);
  frames[`worker_${view}_play1`] = patch(w, [[17, 12, "osso"], [18, 12, "o..."], [19, 12, "o..."], [20, 12, "o..."]]);
  frames[`worker_${view}_drink`] = patch(w, [
    [8, 14, "pp"], [9, 14, "pp"], [10, 14, "oo"], [11, 13, "oss"], [12, 13, "oso"], [13, 12, "oooo"],
    [17, 12, "o..."], [18, 12, "o..."], [19, 12, "o..."], [20, 12, "o..."],
  ]);
  const i = base(`intern_${view}_stand`);
  frames[`intern_${view}_play0`] = patch(i, [[9, 10, "ss"], [10, 10, "ss"], [15, 9, "bbo"]]);
  frames[`intern_${view}_play1`] = patch(i, [[12, 10, "os"], [13, 10, "os"], [14, 10, "ss"], [15, 9, "bbo"]]);
  frames[`intern_${view}_drink`] = patch(i, [[6, 10, "pp"], [7, 10, "pp"], [8, 10, "ss"], [15, 9, "bbo"]]);
}

export const CHAR_FRAMES: Readonly<Record<string, readonly string[]>> = { ...CHAR_ART, ...frames };
