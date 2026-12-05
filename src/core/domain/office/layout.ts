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
  // v2 kinds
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
  | "rug"
  | "copier"
  | "printer"
  | "crt"
  | "tower"
  | "corkBoard"
  | "partition"
  // old-tech clutter
  | "rotaryPhone"
  | "inTray"
  | "cables";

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

/** A standing spot at a game machine (arcade cabinet or foosball table) where an ambient visitor plays. */
export interface PlaySpot {
  kind: "arcade" | "foosball";
  tile: Tile;
  dir: Dir;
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
  /** Standing spots at arcades and foosball tables. */
  playSpots: PlaySpot[];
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
  /** Walkable floor where workers without a desk or standing slot wait. */
  overflow: Tile[];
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
  /** Overflow standing area (defaults to the whole grid). */
  overflow?: Rect;
}

const FLOOR_GLYPHS: Record<string, FloorMaterial> = {
  ".": "wood",
  c: "carpet",
  t: "tile",
  b: "bossWood",
  r: "rug",
};

/** Kinds that do not block pathing (everything else blocks every tile of its footprint). */
const WALKABLE_KINDS = new Set<FurnitureKind>(["door", "drop", "chair", "stool", "rug", "cables"]);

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
          { tile: { x: p.x - 1, y }, dir: "SE" as Dir },
          { tile: { x: p.x + p.w, y }, dir: "NW" as Dir },
        ] as PingPongSpot["players"],
      };
    });

  // arcades face +y (stand in front, facing NE); foosball tables get a player on each long side
  const playSpots: PlaySpot[] = [];
  for (const p of placements) {
    if (p.kind === "arcade") {
      const t = { x: p.x, y: p.y + p.h };
      if (walkable(t)) playSpots.push({ kind: "arcade", tile: t, dir: "NE" });
    } else if (p.kind === "foosball") {
      const near = { x: p.x, y: p.y + p.h }, far = { x: p.x + p.w - 1, y: p.y - 1 };
      if (walkable(near)) playSpots.push({ kind: "foosball", tile: near, dir: "NE" });
      if (walkable(far)) playSpots.push({ kind: "foosball", tile: far, dir: "SW" });
    }
  }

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
    playSpots,
    plantSpots,
    door: spec.door,
    spawn: { x: spec.door.x, y: -1 },
    drop: spec.drop,
    bossSeat: { x: bossSeat.x, y: bossSeat.y },
    bossDesk: { x: boss.x, y: boss.y, w: boss.w, h: boss.h },
    sealed: spec.sealed,
    furniture,
    overflow: tilesOf(spec.overflow ?? { x: 0, y: 0, w: width, h: height }).filter(walkable),
  };
}

const W = 58;
const H = 40;

/** Pod of 4: a SW desk pair stacked on a NE desk pair, so the monitors meet in the middle. Footprint 4x2. */
const pod = (x: number, y: number): Placement[] => [
  place("desk", x, y, 2, 1, "SW"),
  place("desk", x + 2, y, 2, 1, "SW"),
  place("desk", x, y + 1, 2, 1, "NE"),
  place("desk", x + 2, y + 1, 2, 1, "NE"),
];

/** The 56x40 room. Documented in docs/backdrop/OFFICE-SPEC.md ("Room map"). */
function bigOffice(): LayoutSpec {
  const grid: string[][] = Array.from({ length: H }, () => new Array<string>(W).fill("."));
  const fill = (ch: string, x: number, y: number, w: number, h: number): void => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) (grid[j] as string[])[i] = ch;
  };
  fill("b", 0, 0, 12, 9); // boss office
  fill("t", 46, 0, 12, 7); // kitchenette
  fill("c", 0, 10, 14, 14); // lounge
  fill("r", 1, 13, 12, 6); // lounge rug
  fill("r", 25, 1, 11, 6); // reception rug
  const floor = grid.map((r) => r.join(""));

  const placements: Placement[] = [
    // boss office (back corner): desk, seat, drop, shelves
    place("bossDesk", 3, 3, 1, 3),
    place("bossSeat", 2, 4, 1, 1, "SE"),
    place("drop", 4, 4, 1, 1, "NW"),
    place("bookshelf", 4, 0, 4, 1),
    place("filing", 9, 0, 2, 1),
    place("plant", 0, 0),
    place("plant", 11, 0),
    place("plant", 11, 8),
    place("plant", 10, 2),
    place("sofa", 7, 7, 3, 1, "NE"),
    // glass partitions: south wall and east wall with a doorway on the drop row (y 4..5)
    place("partition", 0, 9, 12, 1),
    place("partition", 12, 1, 1, 3),
    place("partition", 12, 6, 1, 4),
    // back wall: whiteboard, cork board, filing, plants, entrance, server closet
    place("whiteboard", 14, 0, 4, 1),
    place("corkBoard", 19, 0, 2, 1),
    place("filing", 22, 0, 2, 1),
    place("plant", 26, 0),
    place("door", 30, 0),
    place("plant", 34, 0),
    place("server", 38, 0, 4, 1),
    place("filing", 43, 0, 2, 1),
    place("reception", 32, 3, 5, 1, "NE"),
    // kitchenette
    place("coffeeMachine", 47, 0),
    place("vending", 49, 0, 2, 1),
    place("fridge", 52, 0),
    place("cooler", 56, 0),
    place("coffeeTable", 48, 3, 4, 1),
    // lounge: wall TVs facing sofas, bean bags, water cooler
    place("tv", 2, 11, 3, 1, "SW"),
    place("coffeeTable", 3, 14, 1, 1),
    place("sofa", 2, 16, 3, 1, "NE"),
    place("tv", 8, 11, 3, 1, "SW"),
    place("coffeeTable", 9, 14, 1, 1),
    place("sofa", 8, 16, 3, 1, "NE"),
    ...[1, 5, 7, 12].map((x) => place("beanBag", x, 19, 1, 1, "NE")),
    place("cooler", 13, 11),
    place("plant", 0, 10),
    place("plant", 13, 22),
    // games corner: 2 ping-pong tables, arcades, foosball
    place("pingPong", 3, 27, 3, 2),
    place("pingPong", 3, 33, 3, 2),
    ...[25, 27, 29].map((y) => place("arcade", 11, y)),
    place("foosball", 9, 33, 2, 1),
    place("foosball", 9, 36, 2, 1),
    place("plant", 0, 24),
    place("plant", 13, 24),
    place("plant", 13, 38),
    // open plan: 2 rows x 4 columns of pods (32 desks)
    ...[14, 23].flatMap((y) => [16, 24, 32, 40].flatMap((x) => pod(x, y))),
    // standing desks along the south edge of the open plan
    ...Array.from({ length: 8 }, (_, i) => place("standingDesk", 16 + i * 2, 34)),
    place("plant", 14, 10),
    place("plant", 45, 10),
    place("plant", 14, 30),
    place("plant", 45, 30),
    place("plant", 33, 10),
    // old-tech props on the east side
    place("copier", 47, 10, 2, 1),
    place("printer", 50, 10),
    place("filing", 52, 10, 2, 1),
    place("crt", 47, 16),
    place("tower", 49, 16),
    place("crt", 52, 16),
    place("tower", 53, 16),
    place("corkBoard", 52, 20, 3, 1),
    place("server", 47, 24, 4, 1),
    place("whiteboard", 52, 28, 3, 1),
    place("crt", 47, 30),
    place("tower", 48, 30),
    place("filing", 50, 33, 2, 1),
    place("printer", 53, 33),
    place("plant", 57, 38),
    place("plant", 46, 38),
    // 25.2: old-tech regrouped into clusters (walkways along y 28..34 and x 15..16 stay open)
    // print station, south-west of the open plan
    place("filing", 17, 38, 2, 1),
    place("printer", 19, 38),
    place("copier", 20, 38, 2, 1),
    place("inTray", 22, 38),
    place("cables", 23, 37),
    // CRT desks along the south wall
    place("crt", 33, 38),
    place("tower", 34, 38),
    place("cables", 35, 37),
    place("crt", 38, 38),
    place("tower", 39, 38),
    place("crt", 42, 38),
    place("tower", 43, 38),
    place("cables", 44, 37),
    // storage / old-tech corner, south-east
    place("copier", 50, 36, 2, 1),
    place("rotaryPhone", 53, 36),
    place("inTray", 55, 36),
    place("crt", 50, 38),
    place("tower", 51, 38),
    place("cables", 52, 37),
    place("printer", 54, 38),
    // junk shelf: filing and phones beside the east print station
    place("rotaryPhone", 51, 10),
    place("inTray", 55, 10),
  ];
  return {
    floor,
    placements,
    zones: [
      { id: "boss", kind: "boss", rect: { x: 0, y: 0, w: 12, h: 9 } },
      { id: "entrance", kind: "entrance", rect: { x: 24, y: 0, w: 14, h: 8 } },
      { id: "kitchen", kind: "kitchen", rect: { x: 46, y: 0, w: 12, h: 7 } },
      { id: "lounge", kind: "lounge", rect: { x: 0, y: 10, w: 14, h: 14 } },
      { id: "games", kind: "games", rect: { x: 0, y: 24, w: 14, h: 16 } },
      { id: "open", kind: "open", rect: { x: 0, y: 0, w: W, h: H } },
    ],
    // everything west of the boss desk (x < 3): unreachable; the boss seat lives here
    sealed: [{ x: 0, y: 0, w: 3, h: 9 }],
    door: { x: 30, y: 0 },
    drop: { x: 4, y: 4 },
    overflow: { x: 16, y: 36, w: 28, h: 3 },
  };
}

export const OFFICE_LAYOUT: Layout = buildLayout(bigOffice());
