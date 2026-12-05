import type { Tile } from "./path";

export type Dir = "NE" | "SE" | "SW" | "NW";
/** Desk facing: the seat is south of the desk (`NE`) or north of it (`SW`). */
export type DeskFacing = "NE" | "SW";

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
  | "standingDesk"
  // v2 kinds (placeholder art until phase 24)
  | "sofa"
  | "beanBag"
  | "coffeeTable"
  | "tv"
  | "pingPong"
  | "arcade"
  | "foosball"
  | "vending"
  | "coffeeMachine"
  | "fridge"
  | "whiteboard"
  | "reception"
  | "rug";

/** A multi-tile object: footprint `x..x+w-1`, `y..y+h-1`. */
export interface Placement {
  kind: FurnitureKind;
  x: number;
  y: number;
  w: number;
  h: number;
  facing: Dir;
}

/** One tile of a placement (what the renderer iterates). */
export interface Furniture {
  kind: FurnitureKind;
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FloorMaterial = "wood" | "carpet" | "tile" | "bossWood" | "rug";
export type ZoneKind = "boss" | "open" | "lounge" | "games" | "kitchen" | "entrance";

export interface Zone {
  id: string;
  kind: ZoneKind;
  rect: Rect;
}

export interface Desk {
  index: number;
  desk: Tile;
  facing: DeskFacing;
  /** Direction a character sits facing (same as `facing`). */
  seatDir: DeskFacing;
  seat: Tile;
  stool: Tile;
}

export interface StandingSlot {
  index: number;
  desk: Tile;
  stand: Tile;
}

export interface LoungeSeat {
  kind: "sofa" | "beanBag";
  tile: Tile;
  /** Direction the sitter faces (toward the TV). */
  dir: Dir;
}

export interface PingPongSpot {
  table: Rect;
  /** The two player tiles at the table ends, with the direction each faces. */
  players: [{ tile: Tile; dir: Dir }, { tile: Tile; dir: Dir }];
}

export type PoiKind = "bookshelf" | "filing" | "server" | "cooler" | "vending" | "coffee" | "fridge";

export interface Poi {
  kind: PoiKind;
  tile: Tile;
  dir: Dir;
}

export interface Layout {
  width: number;
  height: number;
  /** True for furniture, sealed areas and out-of-grid tiles; the door, drop, seats and stools are walkable. */
  blocked(x: number, y: number): boolean;
  /** Floor layer: material of a tile and a deterministic variant (0..2) for texture. */
  floor(x: number, y: number): FloorMaterial;
  floorVariant(x: number, y: number): number;
  /** Placement layer. */
  placements: Placement[];
  zones: Zone[];
  zoneAt(x: number, y: number): Zone | undefined;
  desks: Desk[];
  standing: StandingSlot[];
  pois: Poi[];
  loungeSeats: LoungeSeat[];
  pingPong: PingPongSpot[];
  /** Walkable tiles next to a plant (wander targets). */
  plantSpots: Tile[];
  door: Tile;
  spawn: Tile;
  drop: Tile;
  bossSeat: Tile;
  /** Boss desk footprint; everything behind it (`sealed`) is unreachable. */
  bossDesk: Rect;
  sealed: Rect[];
  /** Per-tile expansion of `placements` (including derived chairs and stools). */
  furniture: Furniture[];
}

export interface LayoutSpec {
  /** Floor-material rows (see FLOOR_GLYPHS); width/height come from here. */
  floor: string[];
  placements: Placement[];
  zones: Zone[];
  /** Rects blocked for pathing (the area behind the boss desk). */
  sealed: Rect[];
  /** Entrance tile in the back wall; characters spawn one tile north of it. */
  door: Tile;
  /** Stand tile for deliveries (in front of the boss desk). */
  drop: Tile;
}

const FLOOR_GLYPHS: Record<string, FloorMaterial> = {
  ".": "wood",
  c: "carpet",
  t: "tile",
  b: "bossWood",
  r: "rug",
};

/** Kinds that do not block pathing (everything else blocks every tile of its footprint). */
const WALKABLE_KINDS = new Set<FurnitureKind>(["door", "drop", "chair", "stool", "rug"]);

const POI_KINDS: Partial<Record<FurnitureKind, PoiKind>> = {
  bookshelf: "bookshelf",
  filing: "filing",
  server: "server",
  cooler: "cooler",
  vending: "vending",
  coffeeMachine: "coffee",
  fridge: "fridge",
};

const NEIGHBOURS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function place(kind: FurnitureKind, x: number, y: number, w = 1, h = 1, facing: Dir = "NE"): Placement {
  return { kind, x, y, w, h, facing };
}

/** Stable per-tile hash for floor texture variants. */
function tileHash(x: number, y: number): number {
  let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

function tilesOf(p: Rect): Tile[] {
  const out: Tile[] = [];
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) out.push({ x, y });
  return out;
}

const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/** Builds the derived chair/stool placements for a desk placement. */
function deskSeats(p: Placement): { facing: DeskFacing; seat: Tile; stool: Tile } {
  const facing: DeskFacing = p.facing === "SW" ? "SW" : "NE";
  const sy = facing === "NE" ? p.y + p.h : p.y - 1;
  return { facing, seat: { x: p.x, y: sy }, stool: { x: p.x + 1, y: sy } };
}

export function buildLayout(spec: LayoutSpec): Layout {
  const height = spec.floor.length;
  const width = spec.floor[0]?.length ?? 0;
  if (height === 0 || spec.floor.some((r) => r.length !== width)) throw new Error("office layout: bad floor map");
  const inGrid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;

  // Derived chairs and stools for every desk, in placement order.
  const placements: Placement[] = [...spec.placements];
  const desks: Desk[] = [];
  for (const p of spec.placements) {
    if (p.kind !== "desk") continue;
    const { facing, seat, stool } = deskSeats(p);
    desks.push({ index: desks.length, desk: { x: p.x, y: p.y }, facing, seatDir: facing, seat, stool });
    placements.push(place("chair", seat.x, seat.y, 1, 1, facing), place("stool", stool.x, stool.y, 1, 1, facing));
  }

  const mask = new Uint8Array(width * height);
  const mark = (x: number, y: number): void => {
    if (inGrid(x, y)) mask[y * width + x] = 1;
  };
  for (const p of placements) if (!WALKABLE_KINDS.has(p.kind)) for (const t of tilesOf(p)) mark(t.x, t.y);
  for (const r of spec.sealed) for (const t of tilesOf(r)) mark(t.x, t.y);
  const blocked = (x: number, y: number): boolean => !inGrid(x, y) || mask[y * width + x] === 1;
  const walkable = (t: Tile): boolean => !blocked(t.x, t.y);

  const floor = (x: number, y: number): FloorMaterial => FLOOR_GLYPHS[spec.floor[y]?.[x] ?? "."] ?? "wood";
  const floorVariant = (x: number, y: number): number => tileHash(x, y) % 3;

  const standing = placements
    .filter((p) => p.kind === "standingDesk")
    .map((p, index) => ({ index, desk: { x: p.x, y: p.y }, stand: { x: p.x + 1, y: p.y } }));

  const pois: Poi[] = [];
  for (const p of placements) {
    const kind = POI_KINDS[p.kind];
    if (!kind) continue;
    for (const t of tilesOf(p)) {
      const access = { x: t.x, y: p.y + p.h };
      if (t.y === p.y + p.h - 1 && walkable(access)) pois.push({ kind, tile: access, dir: "NE" });
    }
  }

  const plantSpots: Tile[] = [];
  for (const p of placements) {
    if (p.kind !== "plant") continue;
    for (const d of NEIGHBOURS) {
      const t = { x: p.x + d.x, y: p.y + d.y };
      if (walkable(t) && !plantSpots.some((s) => s.x === t.x && s.y === t.y)) plantSpots.push(t);
    }
  }

  const loungeSeats: LoungeSeat[] = [];
  for (const p of placements) {
    if (p.kind !== "sofa" && p.kind !== "beanBag") continue;
    for (const t of tilesOf(p)) loungeSeats.push({ kind: p.kind, tile: t, dir: p.facing });
  }

  const pingPong: PingPongSpot[] = placements
    .filter((p) => p.kind === "pingPong")
    .map((p) => {
      const y = p.y + Math.floor(p.h / 2);
      return {
        table: { x: p.x, y: p.y, w: p.w, h: p.h },
        players: [
          { tile: { x: p.x - 1, y }, dir: "NE" as Dir },
          { tile: { x: p.x + p.w, y }, dir: "SW" as Dir },
        ] as PingPongSpot["players"],
      };
    });

  const furniture: Furniture[] = placements.flatMap((p) => tilesOf(p).map((t) => ({ kind: p.kind, x: t.x, y: t.y })));

  const boss = placements.find((p) => p.kind === "bossDesk");
  const bossSeat = placements.find((p) => p.kind === "bossSeat");
  if (!boss || !bossSeat) throw new Error("office layout: missing boss desk or seat");

  return {
    width,
    height,
    blocked,
    floor,
    floorVariant,
    placements,
    zones: spec.zones,
    zoneAt: (x, y) => spec.zones.find((z) => inRect(z.rect, x, y)),
    desks,
    standing,
    pois,
    loungeSeats,
    pingPong,
    plantSpots,
    door: spec.door,
    spawn: { x: spec.door.x, y: -1 },
    drop: spec.drop,
    bossSeat: { x: bossSeat.x, y: bossSeat.y },
    bossDesk: { x: boss.x, y: boss.y, w: boss.w, h: boss.h },
    sealed: spec.sealed,
    furniture,
  };
}

/** The current 32x20 room. Documented in docs/backdrop/OFFICE-SPEC.md ("Room map"); 23.2 swaps in the 56x40 map. */
function currentOffice(): LayoutSpec {
  const floor: string[] = [];
  for (let y = 0; y < 20; y++) {
    let row = "";
    for (let x = 0; x < 32; x++) {
      if (x < 5 && y >= 1 && y <= 3) row += "b";
      else if (x >= 28 && x <= 30 && y >= 1 && y <= 2) row += "t";
      else row += ".";
    }
    floor.push(row);
  }
  const placements: Placement[] = [
    ...[0, 10, 22, 31].map((x) => place("plant", x, 0)),
    place("bookshelf", 1, 0, 4, 1),
    place("filing", 6, 0, 2, 1),
    place("server", 24, 0, 4, 1),
    place("cooler", 29, 0),
    place("door", 16, 0),
    place("bossDesk", 2, 1, 1, 3),
    place("bossSeat", 1, 2, 1, 1, "SE"),
    place("drop", 3, 2, 1, 1, "NW"),
    ...[6, 11, 16].flatMap((y) => [8, 13, 18, 23, 28].map((x) => place("desk", x, y, 2, 1, "NE"))),
    ...[6, 7, 8, 9, 10, 11, 12, 13].map((y) => place("standingDesk", 0, y)),
    ...[0, 8, 16, 24, 31].map((x) => place("plant", x, 19)),
  ];
  return {
    floor,
    placements,
    zones: [
      { id: "boss", kind: "boss", rect: { x: 0, y: 0, w: 5, h: 4 } },
      { id: "kitchen", kind: "kitchen", rect: { x: 28, y: 0, w: 3, h: 3 } },
      { id: "open", kind: "open", rect: { x: 0, y: 0, w: 32, h: 20 } },
    ],
    // behind the boss desk (x < 2, y 1..3): unreachable; the boss seat lives here
    sealed: [{ x: 0, y: 1, w: 2, h: 3 }],
    door: { x: 16, y: 0 },
    drop: { x: 3, y: 2 },
  };
}

export const OFFICE_LAYOUT: Layout = buildLayout(currentOffice());
