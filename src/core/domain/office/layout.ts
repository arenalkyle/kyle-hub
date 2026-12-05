import type { Tile } from "./path";

export type Dir = "NE" | "SE" | "SW" | "NW";

export type FurnitureKind =
  | "plant"
  | "bookshelf"
  | "filing"
  | "server"
  | "cooler"
  | "door"
  | "bossDesk"
  | "bossSeat"
  | "drop"
  | "desk"
  | "chair"
  | "stool"
  | "standingDesk";

export interface Furniture {
  kind: FurnitureKind;
  x: number;
  y: number;
}

export interface Desk {
  index: number;
  desk: Tile;
  seat: Tile;
  stool: Tile;
}

export interface StandingSlot {
  index: number;
  desk: Tile;
  stand: Tile;
}

export type PoiKind = "bookshelf" | "filing" | "server" | "cooler";

export interface Poi {
  kind: PoiKind;
  tile: Tile;
  dir: Dir;
}

export interface Layout {
  width: number;
  height: number;
  /** True for furniture and out-of-grid tiles; the door, drop, seats and stools are walkable. */
  blocked(x: number, y: number): boolean;
  desks: Desk[];
  standing: StandingSlot[];
  pois: Poi[];
  /** Walkable tiles next to a plant (wander targets). */
  plantSpots: Tile[];
  door: Tile;
  spawn: Tile;
  drop: Tile;
  bossSeat: Tile;
  furniture: Furniture[];
}

/** Room map from docs/backdrop/OFFICE-SPEC.md ("Room map"). Do not edit without the spec. */
export const OFFICE_MAP = `
    x 01234567890123456789012345678901
y0    PKKKK.FF..P.....D.....P.RRRR.W.P
y1    ..B.............................
y2    .bBM............................
y3    ..B.............................
y4    ................................
y5    ................................
y6    s.......dd...dd...dd...dd...dd..
y7    s.......wi...wi...wi...wi...wi..
y8    s...............................
y9    s...............................
y10   s...............................
y11   s.......dd...dd...dd...dd...dd..
y12   s.......wi...wi...wi...wi...wi..
y13   s...............................
y14   ................................
y15   ................................
y16   ........dd...dd...dd...dd...dd..
y17   ........wi...wi...wi...wi...wi..
y18   ................................
y19   P.......P.......P.......P......P
`;

const FURNITURE_KINDS: Record<string, FurnitureKind> = {
  P: "plant",
  K: "bookshelf",
  F: "filing",
  R: "server",
  W: "cooler",
  D: "door",
  B: "bossDesk",
  b: "bossSeat",
  M: "drop",
  d: "desk",
  w: "chair",
  i: "stool",
  s: "standingDesk",
};

const BLOCKING = new Set(["P", "K", "F", "R", "W", "B", "b", "d", "s"]);
const POI_KINDS: Record<string, PoiKind> = { K: "bookshelf", F: "filing", R: "server", W: "cooler" };
const DIRS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

function parseRows(map: string): string[] {
  const rows: string[] = [];
  for (const line of map.split("\n")) {
    const m = /^y(\d+)\s+(\S+)$/.exec(line);
    if (!m) continue;
    const y = Number(m[1]);
    if (y !== rows.length) throw new Error(`office map: row y${y} out of order`);
    rows.push(m[2] ?? "");
  }
  if (rows.length === 0) throw new Error("office map: no rows");
  const w = rows[0]?.length ?? 0;
  if (rows.some((r) => r.length !== w)) throw new Error("office map: rows differ in width");
  return rows;
}

export function parseLayout(map: string = OFFICE_MAP): Layout {
  const rows = parseRows(map);
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const at = (x: number, y: number): string => rows[y]?.[x] ?? "";
  const inGrid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  const blocked = (x: number, y: number): boolean => !inGrid(x, y) || BLOCKING.has(at(x, y));
  const walkable = (t: Tile): boolean => !blocked(t.x, t.y);
  const cells: Array<{ x: number; y: number; c: string }> = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) cells.push({ x, y, c: at(x, y) });
  const find = (c: string): Tile[] => cells.filter((k) => k.c === c).map(({ x, y }) => ({ x, y }));
  const one = (c: string): Tile => {
    const t = find(c)[0];
    if (!t) throw new Error(`office map: missing '${c}'`);
    return t;
  };

  const desks: Desk[] = [];
  for (const { x, y, c } of cells) {
    if (c === "d" && at(x - 1, y) !== "d") {
      desks.push({
        index: desks.length,
        desk: { x, y },
        seat: { x, y: y + 1 },
        stool: { x: x + 1, y: y + 1 },
      });
    }
  }
  const standing = find("s").map((t, index) => ({
    index,
    desk: t,
    stand: { x: t.x + 1, y: t.y },
  }));

  const pois: Poi[] = [];
  for (const { x, y, c } of cells) {
    const kind = POI_KINDS[c];
    if (kind && walkable({ x, y: y + 1 })) pois.push({ kind, tile: { x, y: y + 1 }, dir: "NE" });
  }

  const plantSpots: Tile[] = [];
  for (const p of find("P")) {
    for (const d of DIRS) {
      const t = { x: p.x + d.x, y: p.y + d.y };
      if (walkable(t) && !plantSpots.some((s) => s.x === t.x && s.y === t.y)) plantSpots.push(t);
    }
  }

  const furniture: Furniture[] = cells
    .filter((k) => k.c !== "." && FURNITURE_KINDS[k.c] !== undefined)
    .map((k) => ({ kind: FURNITURE_KINDS[k.c] as FurnitureKind, x: k.x, y: k.y }));

  return {
    width,
    height,
    blocked,
    desks,
    standing,
    pois,
    plantSpots,
    door: one("D"),
    spawn: { x: one("D").x, y: -1 },
    drop: one("M"),
    bossSeat: one("b"),
    furniture,
  };
}

export const OFFICE_LAYOUT: Layout = parseLayout();
