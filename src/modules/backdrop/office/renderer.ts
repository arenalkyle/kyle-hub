import { OFFICE_LAYOUT, type CharacterView, type Dir, type FloorMaterial, type FurnitureKind, type OfficeSnapshot } from "../../../core/domain/office";
import { FURNITURE_ART, type SpriteArt } from "./art/furniture";
import { DESK_VARIANTS } from "./art/deskgen";
import { floorTile } from "./art/floorgen";
import { POSTERS, withBlinds } from "./art/walldecor";
import { CHAIR_ART, LEATHER_SEAT_Z, SEAT_Z, type ChairKind } from "./art/chairgen";
import { BOSS_DESK_Z } from "./art/bossgen";
import { placeholderArt } from "./art/placeholder";
import { loungeSeatLayers, propArt } from "./art/propgen";
import { drawBoardScore, drawNoteCounts, drawSpendScreen, TV_WINDOWS, type Displays } from "./displays";
import { drawArcadeScreen, drawCrtScreen, drawCrtOff, drawRally } from "./animated";
import { placeTags, type TagBox } from "./tags";
import { drawList, footprint, pointFootprint, type DepthEntry, type DrawStep, type Footprint } from "./depth";
import { nameTagRows, TAG_PAL } from "./art/font";
import {
  MAT,
  WALL_LEFT, WALL_LEFT_WINDOW,
  WALL_RIGHT, WALL_RIGHT_CLOCK, WALL_RIGHT_DOOR, WALL_RIGHT_WINDOW,
} from "./art/tiles";
import { FURN_PAL, MAT_PAL, OUTLINE, WALL_PAL } from "./art/palette";
import { ELEVATION, EXT_TILES, exteriorArt, exteriorProps, GRASS_FILL, groundAt, groundTile, type ExteriorProp } from "./art/exterior";
import { BUBBLE_ROWS, PADDLE_FWD_ROWS, PADDLE_UP_ROWS, PAPER_HELD_ROWS } from "./bubble";
import { bake, colourWord, sprite, type Palette, type Sprite } from "./pixel";
import { outlineSprite, pickRect, targetBounds, type HitRect, type HitTarget } from "./hit";
import { eveningOn, POUR_MS, rustleOffset, RUSTLE_MS, SNACK_MS, ToyState, type LightMode } from "./toys";
import { characterSprite, poseFor, type View } from "./sprites";

export interface RendererOptions {
  nameTags: boolean;
  dark: boolean;
  /** Evening light level, 0 (dim) to 1 (no tint). Only applies with `dark`. */
  brightness: number;
  /** Light-switch override of the theme (toys.ts); undefined follows `dark`. */
  light?: LightMode | undefined;
}

/** What a pointer over the canvas hit: the sprite and its target. */
export interface Picked {
  target: HitTarget;
  /** Bounding box of all the target's drawn sprites, base pixels. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

/** View centre in base (room) pixels and the pixel scale; `zoom: 0` means "auto" (the room is at least as wide as the canvas). */
export interface Camera {
  cx: number;
  cy: number;
  zoom: number;
}

export interface OfficeRenderer {
  draw(snapshot: OfficeSnapshot, nowMs: number): void;
  resize(width: number, height: number): void;
  setOptions(next: Partial<RendererOptions>): void;
  /** Moves the view by a drag of (dx, dy) canvas pixels. */
  panBy(dx: number, dy: number): void;
  /** Zooms one step in (+) or out (-) keeping the room point under canvas pixel (px, py) still. */
  zoomAt(steps: number, px: number, py: number): void;
  camera(): Camera;
  /** Server LED blink-rate multiplier (1 = normal; 26.2 feeds CPU load here). Default 0.6, a calm blink. */
  setLedRate(rate: number): void;
  /** Live numbers for the in-room displays (26.2). */
  setDisplays(d: Displays): void;
  setCamera(next: Partial<Camera>): void;
  /** The front-most interactive sprite under canvas pixel (px, py) in the last drawn frame (alpha mask, depth order). */
  pick(px: number, py: number): Picked | undefined;
  /** First drawn target of a prop type (preview and tests). */
  find(type: string): Picked | undefined;
  /** Highlights a target's sprites with an accent outline (undefined clears it). */
  setHover(id: string | undefined): void;
  /** Base (room) pixels to CSS px relative to the canvas's top-left. */
  toCss(sx: number, sy: number): { x: number; y: number };
}

const MARGIN = 24;
const MAX_ZOOM = 8;
/** Zoom steps: fractional up to 1.5x, whole above. Levels that would show past the grounds are not offered. */
const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 7, 8] as const;
const GRID_W = OFFICE_LAYOUT.width;
const GRID_H = OFFICE_LAYOUT.height;
/** Floor origin (tile 0, 0) in base pixels: the left wall reaches 16 px per row to the left of it. */
const OX = MARGIN + GRID_H * 16;
const OY = MARGIN + 56;
/** Base canvas size in pixels: the room plus a margin. */
export const ROOM_W = OX + GRID_W * 16 + MARGIN;
export const ROOM_H = OY + (GRID_W + GRID_H) * 8 + MARGIN;
/** The grounds reach this far (base px) past the room box on every side. */
const EXT_PX = EXT_TILES * 16;
/** The world the camera may show, in base pixels. */
const WORLD = { x0: -EXT_PX, y0: -EXT_PX, x1: ROOM_W + EXT_PX, y1: ROOM_H + EXT_PX } as const;
/** Stored cameras with another version (room size or camera model changed) are ignored. */
export const CAMERA_VERSION = `2:${GRID_W}x${GRID_H}`;
/** Wall pieces are 48 px tall; they are drawn so their bottom row sits on the back edge. */
const WALL_RISE = 47;
/** Left wall pieces are mirrored and sheared the other way: their bottom edge is 7 px lower at the outer end. */
const LEFT_WALL_RISE = 46;
const BOSS_LOOK = { outfit: 0, skin: 0, hairStyle: 0, hairColor: 0 } as const;

/**
 * The camera's bounds: the baked grounds (room box plus EXT_PX on every side). The view never shows past them: it
 * cannot zoom out further than they fill, and its edges stay inside them while panning.
 */
export function clampCamera(c: Camera, viewW: number, viewH: number): Camera {
  const axis = (v: number, lo: number, hi: number, half: number): number =>
    hi - lo <= half * 2 ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v));
  return { ...c, cx: axis(c.cx, WORLD.x0, WORLD.x1, viewW / 2), cy: axis(c.cy, WORLD.y0, WORLD.y1, viewH / 2) };
}

/** Smallest scale at which a view of `w x h` canvas px stays inside the world (no plain fill past the grounds). */
export function minWorldScale(w: number, h: number): number {
  return Math.max(w / (WORLD.x1 - WORLD.x0), h / (WORLD.y1 - WORLD.y0));
}

/** Zoom levels offered for a canvas: the listed steps at or above the world-filling scale (or just that scale). */
export function zoomLevels(w: number, h: number): number[] {
  const min = minWorldScale(w, h);
  const ok: number[] = ZOOM_LEVELS.filter((z) => z >= min - 1e-9);
  return ok.length > 0 ? ok : [min];
}

/** Iso projection of a floor point (tile units) to base pixels. */
export function project(x: number, y: number): { sx: number; sy: number } {
  return { sx: OX + (x - y) * 16, sy: OY + (x + y) * 8 };
}

const spriteCache = new Map<string, Sprite>();
function cachedSprite(name: string, rows: readonly string[], pal: Palette): Sprite {
  const hit = spriteCache.get(name);
  if (hit) return hit;
  const s = sprite(rows, pal);
  spriteCache.set(name, s);
  return s;
}

const WALLS = {
  right: {
    plain: cachedSprite("wrPlain", WALL_RIGHT, WALL_PAL),
    window: cachedSprite("wrWindow", WALL_RIGHT_WINDOW, WALL_PAL),
    blinds: [0.35, 0.7].map((f) => cachedSprite(`wrBlinds${f}`, withBlinds(WALL_RIGHT_WINDOW, f), WALL_PAL)),
    clock: cachedSprite("wrClock", WALL_RIGHT_CLOCK, WALL_PAL),
    door: cachedSprite("wrDoor", WALL_RIGHT_DOOR, WALL_PAL),
  },
  left: {
    plain: cachedSprite("wlPlain", WALL_LEFT, WALL_PAL),
    window: cachedSprite("wlWindow", WALL_LEFT_WINDOW, WALL_PAL),
    blinds: [0.35, 0.7].map((f) => cachedSprite(`wlBlinds${f}`, withBlinds(WALL_LEFT_WINDOW, f), WALL_PAL)),
  },
} as const;
const DOORMAT = cachedSprite("doormat", MAT, MAT_PAL);
const BUBBLE = cachedSprite("bubble", BUBBLE_ROWS, { o: OUTLINE, w: "#ffffff", r: "#d9342b" });
const PAPER_HELD = cachedSprite("paperHeld", PAPER_HELD_ROWS, { p: "#fbfaf4", q: "#c9c7bd" });
const PADDLE_PAL = { o: OUTLINE, r: "#d9342b", k: "#6b4528" };
const PADDLE_UP = cachedSprite("paddleUp", PADDLE_UP_ROWS, PADDLE_PAL);
const PADDLE_FWD = cachedSprite("paddleFwd", PADDLE_FWD_ROWS, PADDLE_PAL);

function furnitureSprite(name: string): { s: Sprite; art: SpriteArt } {
  const art = FURNITURE_ART[name];
  if (!art) throw new Error(`office art: missing furniture ${name}`);
  return { s: cachedSprite(`f_${name}`, art.rows, art.pal ?? FURN_PAL), art };
}

/** While a frame's draw list runs, every sprite drawn is recorded here in draw order (for hit-testing); null elsewhere (baked layer, tags). */
let sink: { rects: HitRect[]; target: HitTarget | undefined } | null = null;
const record = (s: Sprite, x: number, y: number, flip: boolean): void => {
  if (sink) sink.rects.push({ target: sink.target, sprite: s, x, y, flip });
};

function drawArt(g: CanvasRenderingContext2D, s: Sprite, art: SpriteArt, sx: number, sy: number, flip = false): void {
  const x = Math.round(sx - (flip ? s.w - art.ax : art.ax)), y = Math.round(sy - art.ay);
  g.drawImage(bake(s, flip), x, y);
  record(s, x, y, flip);
}

/** Draws a prop so that its footprint-centre pixel lands on the projected point (sx, sy). */
function drawProp(g: CanvasRenderingContext2D, name: string, sx: number, sy: number, flip = false, dy = 0): void {
  const { s, art } = furnitureSprite(name);
  drawArt(g, s, art, sx, sy + dy, flip);
}

function drawSprite(g: CanvasRenderingContext2D, s: Sprite, x: number, y: number, flip = false): void {
  g.drawImage(bake(s, flip), Math.round(x), Math.round(y));
  record(s, Math.round(x), Math.round(y), flip);
}

/** Per-frame draw context. */
interface Ctx {
  snap: OfficeSnapshot;
  now: number;
  flickerA: boolean;
  /** Tiles (y * 1000 + x) with a typing character on them. */
  seated: ReadonlySet<number>;
  /** Blink-rate multiplier for server LEDs (25.2 feeds activity here). */
  ledRate: number;
  toys: ToyState;
  /** Live numbers for the TV, whiteboard and cork-board displays (26.2). */
  displays: Displays;
  /** Evening lighting is on (theme or light switch). */
  evening: boolean;
}

type G = CanvasRenderingContext2D;
export type Entry = DepthEntry<G, Ctx>;
export type Step = DrawStep<G, Ctx>;

const tagCache = new Map<string, Sprite>();
function nameTag(name: string): Sprite {
  const hit = tagCache.get(name);
  if (hit) return hit;
  const s = sprite(nameTagRows(name), TAG_PAL);
  tagCache.set(name, s);
  return s;
}

const seatKey = (x: number, y: number): number => Math.floor(y) * 1000 + Math.floor(x);

/** Kinds drawn per tile from hand-made sprites; everything else is a placeholder box or handled elsewhere. */
const TILE_ART = new Set<FurnitureKind>(["cooler", "standingDesk"]);
/** Kinds with no draw entry of their own (seats and desks are built separately). */
const NO_ENTRY = new Set<FurnitureKind>(["door", "drop", "rug", "desk", "bossDesk", "bossSeat", "chair", "stool", "sofa", "beanBag"]);
/** Seated characters are lifted so their hips rest on the seat cushion. */
export const SEAT_LIFT = 0;
/** Seat cushion height (px) at which the sit frames look right with no lift: chair seats are 7. */
const LOUNGE_SEAT_BASE = 1;

/** Server LEDs: each blinks on its own period (scaled by `rate`); every third one is amber. */
export function drawLeds(g: G, leds: ReadonlyArray<{ x: number; y: number }>, sx: number, sy: number, now: number, rate: number): void {
  leds.forEach((p, i) => {
    const period = (160 + ((i * 97) % 340)) / Math.max(0.1, rate);
    const on = (Math.floor(now / period) + i * 5) % 3 !== 0;
    if (!on) return;
    g.fillStyle = i % 3 === 0 ? "#ffb84a" : "#5dff9a";
    g.fillRect(Math.round(sx + p.x), Math.round(sy + p.y), 1, 1);
  });
}

const placeholderSprites = new Map<string, { s: Sprite; art: SpriteArt } | null>();
function placeholderSprite(kind: FurnitureKind, w: number, h: number, wall: boolean): { s: Sprite; art: SpriteArt } | undefined {
  const key = `${kind}:${w}x${h}:${wall ? 1 : 0}`;
  let hit = placeholderSprites.get(key);
  if (hit === undefined) {
    const art = propArt(kind, w, h, wall) ?? placeholderArt(kind, w, h, wall);
    hit = art ? { s: sprite(art.rows, art.pal ?? FURN_PAL), art } : null;
    placeholderSprites.set(key, hit);
  }
  return hit ?? undefined;
}

/** A layer of a seat drawn from art that is not in FURNITURE_ART (lounge seats are generated per placement). */
interface SeatLayer {
  key: string;
  art: SpriteArt;
}

/** A chair, stool, boss chair, sofa or bean bag: back layer, then its occupants, then the front layer. */
interface SeatDef {
  x: number;
  y: number;
  kind: ChairKind | "sofa" | "beanBag";
  dir: Dir;
  /** Lounge seats: the placement footprint, the seat tiles it holds and its layers. */
  group?: { fp: Footprint; tiles: number[]; back: SeatLayer; front?: SeatLayer };
  /** Extra lift for the sitter (the boss chair is taller). */
  lift: number;
  sx: number;
  sy: number;
}

function seatDefs(): SeatDef[] {
  const out: SeatDef[] = [];
  for (const p of OFFICE_LAYOUT.placements) {
    const kind: ChairKind | undefined = p.kind === "chair" ? "office" : p.kind === "stool" ? "stool" : p.kind === "bossSeat" ? "leather" : undefined;
    if (!kind) continue;
    const { sx, sy } = project(p.x + 0.5, p.y + 0.5);
    out.push({ x: p.x, y: p.y, kind, dir: p.facing, lift: kind === "leather" ? LEATHER_SEAT_Z - SEAT_Z : 0, sx, sy });
  }
  for (const p of OFFICE_LAYOUT.placements) {
    if (p.kind !== "sofa" && p.kind !== "beanBag") continue;
    const l = loungeSeatLayers(p.kind, p.w, p.h, p.facing, p.x * 7 + p.y);
    const id = `${p.kind}:${p.w}x${p.h}:${p.kind === "beanBag" ? (p.x * 7 + p.y) % 4 : 0}`;
    const { sx, sy } = project(p.x + p.w / 2, p.y + p.h / 2);
    const tiles: number[] = [];
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) tiles.push(seatKey(x, y));
    out.push({
      x: p.x, y: p.y, kind: p.kind, dir: p.facing, lift: l.seatZ - LOUNGE_SEAT_BASE, sx, sy,
      group: { fp: footprint(p.x, p.y, p.w, p.h), tiles, back: { key: `seat:${id}:back`, art: l.back }, ...(l.front ? { front: { key: `seat:${id}:front`, art: l.front } } : {}) },
    });
  }
  return out;
}

/** The light switch: a wall plate east of the door (a back-wall tile with no furniture, window or poster). */
export const LIGHT_SWITCH = { x: 32, y: 0 } as const;
const SWITCH_PAL = { o: OUTLINE, w: "#e8e2d0", s: "#bdb6a2", g: "#6fbf73", r: "#b8574a" };
const SWITCH_OFF = cachedSprite("switchOff", ["ooooooo", "owwwwwo", "owwswwo", "owwrwwo", "owwrwwo", "owwwwwo", "owwwwwo", "ooooooo"], SWITCH_PAL);
const SWITCH_ON = cachedSprite("switchOn", ["ooooooo", "owwwwwo", "owwgwwo", "owwgwwo", "owwswwo", "owwwwwo", "owwwwwo", "ooooooo"], SWITCH_PAL);
/** A desk lamp: a 5x7 shade on an arm, at the desk's far right corner. */
const LAMP_PAL = { o: OUTLINE, g: "#8b8f98", y: "#ffe27a", s: "#5a5e68" };
const LAMP_OFF = cachedSprite("lampOff", ["..ggg", ".gggo", "..soo", "..so.", "..so.", ".sso.", ".ooo."], LAMP_PAL);
const LAMP_ON = cachedSprite("lampOn", ["..yyy", ".yyyo", "..soo", "..so.", "..so.", ".sso.", ".ooo."], LAMP_PAL);
const LAMP_DX = 8, LAMP_DY = -17;

const PROP_LABEL: Partial<Record<string, string>> = {
  plant: "Plant", bookshelf: "Bookshelf", server: "Server rack", whiteboard: "Whiteboard", corkBoard: "Cork board", tv: "TV",
  arcade: "Arcade cabinet", pingPong: "Ping-pong table", vending: "Vending machine", coffeeMachine: "Coffee machine", fridge: "Fridge",
  cooler: "Water cooler", crt: "CRT monitor", foosball: "Foosball table", bossDesk: "Boss's desk", desk: "Desk lamp", lightSwitch: "Light switch",
  reception: "Reception",
};
/** Hover/click target of a prop kind, or undefined when the kind is only scenery (it still occludes what is behind it). */
function propTarget(kind: string, id: string, extra?: { table: number }): HitTarget | undefined {
  const label = PROP_LABEL[kind];
  return label ? { kind: "prop", id, label, type: kind, ...extra } : undefined;
}

/** A snack dropping out of the vending machine into the tray slot (progress 0..1). */
function drawSnack(g: G, sx: number, sy: number, p: number | undefined): void {
  if (p === undefined) return;
  const fall = Math.min(1, p * 1.5);
  const y = sy - 30 + Math.round(26 * fall * fall) - (p > 0.7 ? Math.round(1.5 * Math.sin((p - 0.7) * 12)) : 0);
  g.fillStyle = "#3a2a1a";
  g.fillRect(sx - 19, y - 1, 6, 5);
  g.fillStyle = "#e0a63a";
  g.fillRect(sx - 18, y, 4, 3);
}

/** A cup filling under the coffee spout, with a stream and rising steam. */
function drawPour(g: G, sx: number, sy: number, p: number | undefined): void {
  if (p === undefined) return;
  g.fillStyle = "#f2efe6";
  g.fillRect(sx - 5, sy - 15, 5, 5);
  g.fillStyle = "#5a3820";
  if (p < 0.65) g.fillRect(sx - 3, sy - 21, 1, 6);
  g.fillRect(sx - 4, sy - 14, 3, Math.min(3, Math.ceil(p * 4)));
  if (p > 0.5) {
    g.fillStyle = "rgba(255,255,255,0.6)";
    const t = (p - 0.5) * 2;
    g.fillRect(sx - 4 + (Math.round(t * 6) % 2), sy - 18 - Math.round(t * 5), 1, 2);
    g.fillRect(sx - 1 - (Math.round(t * 6) % 2), sy - 20 - Math.round(t * 6), 1, 2);
  }
}

/**
 * Every static prop entry, built once from the layout. Frame-dependent art (screens, LEDs) is resolved inside
 * `draw` from the context, so this list never changes. Depth order is kept (props sort with characters),
 * which is why props are entries and not part of the baked layer.
 */
export function buildPropEntries(): Entry[] {
  const out: Entry[] = [];
  const L = OFFICE_LAYOUT;
  let tvSeen = 0;
  const add = (id: string, fp: Footprint, sx: number, sy: number, draw: Step["draw"], target?: HitTarget): void => {
    out.push({ fp, pri: 0, sx, sy, steps: [{ id, draw, ...(target ? { target } : {}) }] });
  };
  for (const p of L.placements) {
    if (NO_ENTRY.has(p.kind)) continue;
    if (TILE_ART.has(p.kind)) {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
        const { sx, sy } = project(x + 0.5, y + 0.5);
        const fp = footprint(x, y);
        const id = `${p.kind}@${x},${y}`;
        switch (p.kind) {
          case "cooler":
            add(id, fp, sx, sy, (g) => drawProp(g, p.kind, sx, sy), propTarget(p.kind, id));
            break;
          case "standingDesk":
            add(id, fp, sx, sy, (g, c) => {
              const on = c.seated.has(seatKey(x + 1, y));
              drawProp(g, on ? (c.flickerA ? "standing_a" : "standing_b") : "standing_off", sx, sy);
            });
            break;
          default: break;
        }
      }
      continue;
    }
    const ph = placeholderSprite(p.kind, p.w, p.h, p.y === 0);
    if (!ph) continue;
    const { sx, sy } = project(p.x + p.w / 2, p.y + p.h / 2);
    const leds = ph.art.points?.leds;
    const screen = ph.art.areas?.screen;
    const score = ph.art.areas?.score;
    const pins = ph.art.points?.notes;
    const table = p.kind === "pingPong" ? L.pingPong.findIndex((t) => t.table.x === p.x && t.table.y === p.y) : -1;
    const pid = `${p.kind}@${p.x},${p.y}`;
    const tvIndex = p.kind === "tv" ? tvSeen++ : -1;
    add(pid, footprint(p.x, p.y, p.w, p.h), sx, sy, (g, c) => {
      drawArt(g, ph.s, ph.art, sx + (p.kind === "plant" ? rustleOffset(c.toys.progress(pid, c.now, RUSTLE_MS)) : 0), sy);
      if (leds) drawLeds(g, leds, sx, sy, c.now, c.ledRate);
      if (screen && p.kind === "arcade") drawArcadeScreen(g, screen, sx, sy, c.now);
      else if (screen && p.kind === "crt") (c.toys.crtStatic(pid) ? drawCrtScreen : drawCrtOff)(g, screen, sx, sy, c.now);
      if (screen && tvIndex >= 0) drawSpendScreen(g, screen, sx, sy, c.displays.spend, TV_WINDOWS[tvIndex % TV_WINDOWS.length] ?? 30, c.now, tvIndex * 1700);
      if (score && p.kind === "whiteboard" && c.displays.brainScore !== undefined) drawBoardScore(g, score, sx, sy, c.displays.brainScore);
      if (pins && p.kind === "corkBoard" && c.displays.notes) drawNoteCounts(g, pins, sx, sy, c.displays.notes);
      if (p.kind === "vending") drawSnack(g, sx, sy, c.toys.progress(pid, c.now, SNACK_MS));
      else if (p.kind === "coffeeMachine") drawPour(g, sx, sy, c.toys.progress(pid, c.now, POUR_MS));
      if (table >= 0) {
        const m = c.snap.matches.find((q) => q.table === table);
        if (m) drawRally(g, m, p, c.now, project);
      }
    }, propTarget(p.kind, pid, table >= 0 ? { table } : undefined));
  }
  for (const d of L.desks) {
    const p = project(d.desk.x + 1, d.desk.y + 0.5);
    const base = `${d.facing === "SW" ? "deskSW" : "desk"}${d.index % DESK_VARIANTS}`;
    const did = `desk@${d.desk.x},${d.desk.y}`;
    add(did, footprint(d.desk.x, d.desk.y, 2, 1), p.sx, p.sy, (g, c) => {
      const state = c.seated.has(seatKey(d.seat.x, d.seat.y)) ? (c.flickerA ? "a" : "b") : "off";
      drawProp(g, `${base}_${state}`, p.sx, p.sy);
      drawSprite(g, c.toys.lampOn(did) ? LAMP_ON : LAMP_OFF, p.sx + LAMP_DX, p.sy + LAMP_DY);
    }, propTarget("desk", did));
  }
  const bd = L.bossDesk;
  const boss = project(bd.x + bd.w / 2, bd.y + bd.h / 2);
  add("bossDesk", footprint(bd.x, bd.y, bd.w, bd.h), boss.sx, boss.sy, (g, c) => {
    drawProp(g, c.snap.boss.pose === "receive" || c.flickerA ? "bossDesk_a" : "bossDesk_b", boss.sx, boss.sy);
    if (c.snap.boss.papers > 0) drawProp(g, `papers_${Math.min(c.snap.boss.papers, 12)}`, boss.sx, boss.sy, false, BOSS_PAPER_DY);
  }, propTarget("bossDesk", "bossDesk"));
  // light switch on the back wall, two tiles east of the door
  const sw = project(LIGHT_SWITCH.x + 0.5, LIGHT_SWITCH.y);
  add("lightSwitch", footprint(LIGHT_SWITCH.x, LIGHT_SWITCH.y), sw.sx, sw.sy, (g, c) => drawSprite(g, c.evening ? SWITCH_ON : SWITCH_OFF, sw.sx - 3, sw.sy - 2 - 24), propTarget("lightSwitch", "lightSwitch"));
  // the return of the L: two tiles west of the desk's south end (inside the sealed area)
  const ret = project(bd.x - 1, bd.y + bd.h - 0.5);
  add("bossReturn", footprint(bd.x - 2, bd.y + bd.h - 1, 2, 1), ret.sx, ret.sy, (g) => drawProp(g, "bossReturn", ret.sx, ret.sy));
  return out;
}

/** Papers sit on the desk top (the old art had them at height 7). */
const BOSS_PAPER_DY = -(BOSS_DESK_Z - 7);

/** Hand position (column, row) of the right hand in each play frame, per role: the paddle is drawn from it. */
const PADDLE_HAND = {
  worker: [{ col: 15, row: 12 }, { col: 15, row: 17 }],
  intern: [{ col: 11, row: 9 }, { col: 11, row: 13 }],
} as const;

/** Short state text for the tooltip. */
export function characterState(c: Pick<CharacterView, "pose" | "bubble" | "carrying">): string {
  if (c.bubble === "!") return "needs input";
  switch (c.pose) {
    case "sit-type": return "working";
    case "sit-idle": case "stand": return "idle";
    case "play": return "playing ping-pong";
    case "drink": return "having a drink";
    case "hand-over": return "handing in a paper";
    default: return c.carrying ? "delivering a paper" : "walking";
  }
}

/** Hover/click target of a character: workers focus their own terminal tile, interns their parent's, visitors nothing. */
export function characterTarget(c: CharacterView): HitTarget {
  const type = c.visitor ? "visitor" : c.role;
  const ref = c.visitor ? undefined : c.role === "intern" ? c.parentId : c.id;
  return { kind: "character", id: c.key, label: c.visitor ? "Visitor" : c.name, type, detail: characterState(c), ...(ref ? { ref } : {}) };
}

function charStep(c: CharacterView, lift: number): { step: Step; fp: Footprint; sx: number; sy: number } {
  const { sx, sy } = project(c.x, c.y);
  const { view, flip } = poseFor(c.dir, c.pose);
  const s = characterSprite(c.role, c.look, view, c.pose, c.frame);
  const bob = c.pose === "walk" && c.frame % 2 === 1 ? -1 : 0;
  const x = sx - Math.floor(s.w / 2);
  const y = sy - s.h + 2 + bob - lift;
  return {
    sx, sy, fp: pointFootprint(c.x, c.y),
    step: {
      id: `char:${c.id}`,
      target: characterTarget(c),
      draw: (g) => {
        drawSprite(g, s, x, y, flip);
        if (c.carrying && c.pose === "walk") drawSprite(g, PAPER_HELD, sx + (flip ? -9 : 5), sy - 12 + bob, flip);
        if (c.pose === "play") {
          const f = c.frame % 2;
          const hand = PADDLE_HAND[c.role === "intern" ? "intern" : "worker"][f] as { col: number; row: number };
          const pad = f === 0 ? PADDLE_UP : PADDLE_FWD;
          const hx = flip ? x + s.w - 1 - hand.col : x + hand.col;
          const px = flip ? hx - pad.w + 1 : hx;
          drawSprite(g, pad, px, y + hand.row - (f === 0 ? pad.h - 1 : 2), flip);
        }
      },
    },
  };
}

const isSitting = (c: CharacterView): boolean => c.pose === "sit-type" || c.pose === "sit-idle";

/** Entry for a lounge seat placement: back layer, its occupants (nearest the camera last), then the front layer. */
function loungeEntry(seat: SeatDef, group: NonNullable<SeatDef["group"]>, occupants: CharacterView[], used: Set<string>): Entry {
  const steps: Step[] = [{ id: `${seat.kind}@${seat.x},${seat.y}:back`, draw: (g) => drawLayer(g, group.back, seat.sx, seat.sy) }];
  for (const who of [...occupants].sort((a, b) => a.x + a.y - (b.x + b.y))) {
    used.add(who.key);
    steps.push(charStep(who, SEAT_LIFT + seat.lift).step);
  }
  if (group.front) {
    const front = group.front;
    steps.push({ id: `${seat.kind}@${seat.x},${seat.y}:front`, draw: (g) => drawLayer(g, front, seat.sx, seat.sy) });
  }
  return { fp: group.fp, pri: 0, sx: seat.sx, sy: seat.sy, steps };
}

function drawLayer(g: G, layer: SeatLayer, sx: number, sy: number): void {
  const s = cachedSprite(layer.key, layer.art.rows, layer.art.pal ?? FURN_PAL);
  drawArt(g, s, layer.art, sx, sy);
}

/** Entries for seats (with the occupant folded in) and for characters that are not sitting on a seat. */
export function seatAndCharEntries(seats: readonly SeatDef[], snap: OfficeSnapshot, now: number): Entry[] {
  const out: Entry[] = [];
  const occupant = new Map<number, CharacterView>();
  for (const c of snap.chars) if (isSitting(c)) occupant.set(seatKey(c.x, c.y), c);
  const used = new Set<string>();
  for (const seat of seats) {
    if (seat.group) {
      const tiles = new Set(seat.group.tiles);
      out.push(loungeEntry(seat, seat.group, snap.chars.filter((c) => isSitting(c) && tiles.has(seatKey(c.x, c.y))), used));
      continue;
    }
    const steps: Step[] = [];
    const id = `${seat.kind}@${seat.x},${seat.y}`;
    const base = `chair:${seat.kind}:${seat.dir}`;
    if (seat.kind === "sofa" || seat.kind === "beanBag") continue;
    steps.push({ id: `${id}:back`, draw: (g) => drawProp(g, `${base}:back`, seat.sx, seat.sy) });
    let who: CharacterView | undefined;
    if (seat.kind === "leather") {
      // the boss is not a snapshot character: synthesise one for the grouped draw
      const bossPose = snap.boss.pose === "receive" ? "hand-over" : "sit-type";
      const bs = characterSprite("boss", BOSS_LOOK, "SE" satisfies View, bossPose, Math.floor(now / 250));
      steps.push({ id: "char:boss", target: { kind: "character", id: "boss", label: "Boss", type: "boss", detail: snap.boss.pose === "receive" ? "taking a paper" : "working" }, draw: (g) => drawSprite(g, bs, seat.sx - Math.floor(bs.w / 2), seat.sy - bs.h + 2 - seat.lift - SEAT_LIFT) });
    } else {
      who = occupant.get(seatKey(seat.x, seat.y));
      if (who) {
        used.add(who.key);
        steps.push(charStep(who, SEAT_LIFT).step);
      }
    }
    if (CHAIR_ART[`${base}:front`]) steps.push({ id: `${id}:front`, draw: (g) => drawProp(g, `${base}:front`, seat.sx, seat.sy) });
    out.push({ fp: footprint(seat.x, seat.y), pri: 0, sx: seat.sx, sy: seat.sy, steps });
  }
  for (const c of snap.chars) {
    if (used.has(c.key)) continue;
    const e = charStep(c, 0);
    out.push({ fp: e.fp, pri: 1, sx: e.sx, sy: e.sy, steps: [e.step] });
  }
  return out;
}

/**
 * The full back-to-front draw list for a frame. Pure (no canvas), so tests can assert the order of draws;
 * `inView` culls entries by their anchor.
 */
export function buildDrawList(props: readonly Entry[], seats: readonly SeatDef[], snap: OfficeSnapshot, now: number, inView: (sx: number, sy: number) => boolean = () => true): Step[] {
  const entries = [...props.filter((e) => inView(e.sx, e.sy))];
  for (const e of seatAndCharEntries(seats, snap, now)) if (inView(e.sx, e.sy)) entries.push(e);
  return drawList(entries);
}

export { seatDefs };

const CLOCK_X = 9;
/** Per-window blind state: open, half or mostly drawn (stable by position). */
const blindPick = (i: number): 0 | 1 | 2 => ((i * 7 + 3) % 3) as 0 | 1 | 2;

/** Wall band along a wall in wall space: `t` in tiles along it, z px above the wall's base. Drawn one pixel column at a time so slopes stay crisp. */
function wallRect(g: CanvasRenderingContext2D, side: "right" | "left", t0: number, t1: number, z0: number, z1: number, colour: string): void {
  g.fillStyle = colour;
  const lift = side === "right" ? 2 : 2;
  const from = Math.round(16 * t0), to = Math.round(16 * t1);
  for (let c = from; c < to; c++) {
    const t = c / 16;
    const px = side === "right" ? OX + c : OX - c - 1;
    const base = OY + 8 * t + (side === "right" ? 0 : 0);
    g.fillRect(px, Math.round(base - lift - z1), 1, z1 - z0);
  }
}

function drawWalls(g: CanvasRenderingContext2D): void {
  const L = OFFICE_LAYOUT;
  const doorX = L.door.x;
  let win = 0;
  for (let x = 0; x < GRID_W; x++) {
    const nearDoor = Math.abs(x - doorX) <= 1;
    const isWindow = x % 5 === 3 && !nearDoor && x !== CLOCK_X;
    const kind = x === doorX ? WALLS.right.door
      : x === CLOCK_X ? WALLS.right.clock
      : isWindow ? (WALLS.right.blinds[blindPick(win) - 1] ?? WALLS.right.window)
      : WALLS.right.plain;
    if (isWindow) win++;
    drawSprite(g, kind, OX + 16 * x, OY + 8 * x - WALL_RISE);
  }
  win = 0;
  for (let y = 0; y < GRID_H; y++) {
    const isWindow = y % 5 === 2;
    const kind = isWindow ? (WALLS.left.blinds[blindPick(win) - 1] ?? WALLS.left.window) : WALLS.left.plain;
    if (isWindow) win++;
    drawSprite(g, kind, OX - 16 * y - 16, OY + 8 * y - LEFT_WALL_RISE);
  }
  drawWallDecor(g);
}

/** Dark wood panelling in the boss office and framed posters on free wall tiles. */
function drawWallDecor(g: CanvasRenderingContext2D): void {
  const L = OFFICE_LAYOUT;
  const boss = L.zones.find((z) => z.kind === "boss")?.rect;
  if (boss) {
    for (const side of ["right", "left"] as const) {
      const n = side === "right" ? boss.w : boss.h;
      wallRect(g, side, 0, n, 5, 16, "#4f321f");
      wallRect(g, side, 0, n, 16, 17, "#8a5b36");
      for (let i = 1; i < n; i++) wallRect(g, side, i - 0.03, i + 0.03, 5, 16, "#3a2315");
    }
  }
  const occupied = new Set<string>();
  for (const f of L.furniture) if (f.kind !== "rug" && f.kind !== "door") occupied.add(`${f.x},${f.y}`);
  const poster = (side: "right" | "left", i: number, tile: number, n: number): void => {
    const d = POSTERS[(tile * 5 + n) % POSTERS.length];
    if (!d) return;
    const t0 = i + 0.25, t1 = i + 0.75, z0 = 24, z1 = 40;
    wallRect(g, side, t0, t1, z0, z1, d.frame);
    wallRect(g, side, t0 + 1 / 16, t1 - 1 / 16, z0 + 1, z1 - 1, d.paper);
    const h = z1 - z0 - 2;
    for (const b of d.bands) wallRect(g, side, t0 + 2 / 16, t1 - 2 / 16, z0 + 1 + Math.round(h * b.from), z0 + 1 + Math.round(h * b.to), b.colour);
  };
  let n = 0;
  for (let x = 0; x < GRID_W; x++) {
    const win = x % 5 === 3, door = Math.abs(x - L.door.x) <= 1;
    if (win || door || x === CLOCK_X || occupied.has(`${x},0`) || occupied.has(`${x},1`) && x < 2) continue;
    if (x % 3 === 1) poster("right", x, x, n++);
  }
  for (let y = 0; y < GRID_H; y++) {
    if (y % 5 === 2 || occupied.has(`0,${y}`)) continue;
    if (y % 3 === 0) poster("left", y, y, n++);
  }
}

const floorSprite = (m: FloorMaterial, variant: number, edges = 15): Sprite => {
  const t = floorTile(m, variant, edges);
  return cachedSprite(`floor:${m}:${variant}:${m === "rug" ? edges : 0}`, t.rows, t.pal);
};

/** Edge flags for a rug tile: set where the neighbour is not rug (the border is drawn there). */
function rugEdges(x: number, y: number): number {
  const L = OFFICE_LAYOUT;
  const rug = (i: number, j: number): boolean => L.floor(i, j) === "rug";
  return (rug(x - 1, y) ? 0 : 1) | (rug(x, y - 1) ? 0 : 2) | (rug(x + 1, y) ? 0 : 4) | (rug(x, y + 1) ? 0 : 8);
}

function drawFloor(g: CanvasRenderingContext2D): void {
  const L = OFFICE_LAYOUT;
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const { sx, sy } = project(x, y);
    const m = L.floor(x, y);
    if (m === "rug") {
      drawSprite(g, floorSprite("rug", L.floorVariant(x, y), rugEdges(x, y)), sx - 16, sy);
    } else {
      drawSprite(g, floorSprite(m, L.floorVariant(x, y)), sx - 16, sy);
    }
  }
  // doormat in front of the entrance
  const door = project(L.door.x, L.door.y);
  drawSprite(g, DOORMAT, door.sx - 16, door.sy);
}

function offscreen(w: number, h: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("office renderer: 2d context unavailable");
  g.imageSmoothingEnabled = false;
  return { canvas, g };
}

/** Floor, slab edge and walls baked once at base scale (they sit behind everything, so they never need re-sorting). */
function bakeStatic(): HTMLCanvasElement {
  const { canvas, g } = offscreen(ROOM_W, ROOM_H);
  drawFloor(g);
  drawWalls(g);
  return canvas;
}

/**
 * The storey below the office: a facade under the two open (front) edges, from street level (ELEVATION px down) up to
 * the floor edge, with a window per tile, a cornice, a plinth and the street entrance on the right side.
 */
function drawFacade(g: CanvasRenderingContext2D): void {
  const E = ELEVATION;
  const CORNICE = 7, PLINTH = 3, WIN_LO = 20, WIN_HI = E - 17;
  const door = Math.floor(GRID_H / 2);
  type Pal = { wall: string; cornice: string; plinth: string; glass: string; shine: string; frame: string; sill: string };
  const lit: Pal = { wall: "#d8c7a8", cornice: "#b8af9f", plinth: "#6e675d", glass: "#4d6f8f", shine: "#9cc0dc", frame: "#4a423a", sill: "#efe6d2" };
  const dim: Pal = { wall: "#a9997f", cornice: "#8f877a", plinth: "#57514a", glass: "#3c5a75", shine: "#7ea2be", frame: "#3a3430", sill: "#c4b9a2" };
  /** One pixel column of a face: `top` is the floor edge's screen y, `f` the column within its tile, `entrance` a door bay. */
  const column = (x: number, top: number, f: number, p: Pal, entrance: boolean): void => {
    const yOf = (z: number): number => top + (E - z);
    const band = (z0: number, z1: number, c: string): void => {
      g.fillStyle = c;
      g.fillRect(x, yOf(z1), 1, z1 - z0);
    };
    band(0, E, p.wall);
    // the cornice reaches 2 px up under the floor edge, so the floor's stepped edge leaves no gap (the floor covers it)
    band(E - CORNICE, E + 2, p.cornice);
    band(0, PLINTH, p.plinth);
    if (entrance) {
      if (f >= 1 && f < 15) {
        band(PLINTH, 40, f === 1 || f === 14 || f === 8 ? p.frame : p.glass);
        band(36, 38, p.shine);
        band(40, 42, p.frame);
        band(42, 46, "#c0504d"); // awning
      }
    } else if (f >= 3 && f < 13) {
      band(WIN_LO - 1, WIN_LO, p.sill);
      band(WIN_LO, WIN_HI, f === 3 || f === 12 || f === 8 ? p.frame : p.glass);
      if (f > 3 && f < 8) band(WIN_HI - 6, WIN_HI - 3, p.shine);
      band(WIN_HI, WIN_HI + 1, p.frame);
    }
    g.fillStyle = OUTLINE;
    g.fillRect(x, top - 0, 1, 1);
    g.fillRect(x, top + E, 1, 1);
  };
  // left-front face (plane y = GRID_H), lit: from the left corner to the front corner, rising 1 px per 2 columns
  const a = project(0, GRID_H);
  for (let c = 0; c < GRID_W * 16; c++) column(a.sx + c, Math.round(a.sy + c / 2), c % 16, lit, false);
  // right-front face (plane x = GRID_W), in shade: from the front corner up to the right corner
  const b = project(GRID_W, GRID_H);
  for (let c = 0; c < GRID_H * 16; c++) {
    const tile = GRID_H - 1 - Math.floor(c / 16);
    column(b.sx + c, Math.round(b.sy - c / 2), 15 - (c % 16), dim, tile === door || tile === door - 1);
  }
  // the building's front corner and its outer corners
  g.fillStyle = OUTLINE;
  g.fillRect(b.sx, b.sy, 1, E);
  g.fillRect(a.sx, a.sy, 1, E);
  const r = project(GRID_W, 0);
  g.fillRect(r.sx, r.sy, 1, E);
}

const EXT_PROPS: readonly ExteriorProp[] = exteriorProps(GRID_W, GRID_H);
const extSprites = new Map<string, Sprite>();
const groundSprites = new WeakMap<object, Sprite>();
function drawExteriorProps(g: CanvasRenderingContext2D, props: readonly ExteriorProp[]): void {
  for (const p of [...props].sort((a, b) => a.x + a.w / 2 + a.y + a.h / 2 - (b.x + b.w / 2 + b.y + b.h / 2))) {
    const art = exteriorArt(p.kind, p.variant);
    const key = `${p.kind}:${p.variant}`;
    let s = extSprites.get(key);
    if (!s) {
      s = sprite(art.rows, art.pal ?? FURN_PAL);
      extSprites.set(key, s);
    }
    const { sx, sy } = project(p.x + p.w / 2, p.y + p.h / 2);
    g.drawImage(bake(s, false), Math.round(sx - art.ax), Math.round(sy + ELEVATION - art.ay));
  }
}

/**
 * The grounds (street level, ELEVATION px below the office floor), baked at base scale on a canvas `EXT_PX` larger than the room box on each side (base point (0, 0) is
 * at (EXT_PX, EXT_PX)). `back` holds the ground and the props behind the walls (drawn before the room); `front` the
 * props on the open sides (drawn after everything in the room, which is always behind them).
 */
function bakeGrounds(): { back: HTMLCanvasElement; front: HTMLCanvasElement } {
  const W = ROOM_W + EXT_PX * 2, H = ROOM_H + EXT_PX * 2;
  const back = offscreen(W, H), front = offscreen(W, H);
  back.g.fillStyle = GRASS_FILL;
  back.g.fillRect(0, 0, W, H);
  back.g.translate(EXT_PX, EXT_PX);
  front.g.translate(EXT_PX, EXT_PX);
  const span = Math.ceil((ROOM_W + ROOM_H) / 16) + EXT_TILES * 2;
  for (let y = -span; y < GRID_H + span; y++) for (let x = -span; x < GRID_W + span; x++) {
    const { sx } = project(x, y);
    const sy = project(x, y).sy + ELEVATION;
    if (sx + 16 < -EXT_PX || sx - 16 > ROOM_W + EXT_PX || sy + 16 < -EXT_PX || sy > ROOM_H + EXT_PX) continue;
    const gk = groundAt(x, y, GRID_W, GRID_H);
    if (!gk) continue;
    const t = groundTile(gk.kind, x, y, gk.line);
    let s = groundSprites.get(t);
    if (!s) {
      s = sprite(t.rows, t.pal);
      groundSprites.set(t, s);
    }
    back.g.drawImage(bake(s, false), sx - 16, sy);
  }
  drawExteriorProps(back.g, EXT_PROPS.filter((p) => p.x < GRID_W && p.y < GRID_H));
  drawFacade(back.g);
  drawExteriorProps(front.g, EXT_PROPS.filter((p) => p.x >= GRID_W || p.y >= GRID_H));
  return { back: back.canvas, front: front.canvas };
}

/** Evening tint: the night colour mixed toward white by `brightness`. */
export function eveningTint(brightness: number): string {
  const b = Math.min(1, Math.max(0, brightness));
  const night = [0x4b, 0x5c, 0x96];
  const hex = night.map((c) => Math.round(c + (255 - c) * b).toString(16).padStart(2, "0")).join("");
  return `#${hex}`;
}

function spot(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, colour);
  // fade out in the same hue (a transparent black end would darken the ring and show as a halo)
  grad.addColorStop(1, colour.replace(/,[\d.]+\)$/, ",0)"));
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Warm ceiling-light pools, baked on black and added with `lighter`; rebuilt when the brightness changes. */
function bakePools(brightness: number): HTMLCanvasElement {
  const { canvas, g } = offscreen(ROOM_W, ROOM_H);
  g.fillStyle = "#000";
  g.fillRect(0, 0, ROOM_W, ROOM_H);
  g.globalCompositeOperation = "lighter";
  const pool = (0.06 + 0.1 * (1 - Math.min(1, Math.max(0, brightness)))).toFixed(3);
  for (let y = 3; y < GRID_H; y += 5) for (let x = 3; x < GRID_W; x += 5) {
    const p = project(x + 0.5, y + 0.5);
    spot(g, p.sx, p.sy, 56, `rgba(255,210,150,${pool})`);
  }
  return canvas;
}

const SERVER_TILES = OFFICE_LAYOUT.furniture.filter((f) => f.kind === "server");

/** Evening glow spots at lit monitors, the boss monitor and server LEDs (culled to the view). */
function drawGlows(g: CanvasRenderingContext2D, c: Ctx, inView: (sx: number, sy: number) => boolean): void {
  g.globalCompositeOperation = "lighter";
  for (const d of OFFICE_LAYOUT.desks) {
    const lamp = project(d.desk.x + 1, d.desk.y + 0.5);
    if (c.toys.lampOn(`desk@${d.desk.x},${d.desk.y}`) && inView(lamp.sx, lamp.sy)) spot(g, lamp.sx + LAMP_DX + 2, lamp.sy + LAMP_DY + 2, 22, "rgba(255,214,120,0.5)");
    if (!c.seated.has(seatKey(d.seat.x, d.seat.y))) continue;
    const p = project(d.desk.x + 1, d.desk.y + 0.22);
    if (inView(p.sx, p.sy)) spot(g, p.sx, p.sy - 32, 16, "rgba(70,150,210,0.45)");
  }
  const bd = OFFICE_LAYOUT.bossDesk;
  const b = project(bd.x + 0.4, bd.y + 0.4);
  spot(g, b.sx, b.sy - 28, 12, "rgba(70,150,210,0.4)");
  for (const f of SERVER_TILES) {
    const p = project(f.x + 0.5, f.y + 0.5);
    if (!inView(p.sx, p.sy)) continue;
    spot(g, p.sx - 4, p.sy - 30, 5, "rgba(120,255,160,0.55)");
    spot(g, p.sx + 4, p.sy - 26, 4, "rgba(255,190,80,0.5)");
  }
  g.globalCompositeOperation = "source-over";
}

export function createOfficeRenderer(canvas: HTMLCanvasElement, initial: RendererOptions, toys: ToyState = new ToyState()): OfficeRenderer {
  const g = canvas.getContext("2d");
  if (!g) throw new Error("office renderer: 2d context unavailable");
  const opts: RendererOptions = { ...initial };
  const cam: Camera = { cx: ROOM_W / 2, cy: ROOM_H / 2, zoom: 0 };
  let staticLayer: HTMLCanvasElement | undefined;
  let grounds: { back: HTMLCanvasElement; front: HTMLCanvasElement } | undefined;
  let ledRate = 0.6;
  let displays: Displays = {};
  let pools: { brightness: number; canvas: HTMLCanvasElement } | undefined;
  const props = buildPropEntries();
  const seats = seatDefs();
  /** Sprites of the last frame, back to front (for picking). */
  let hits: HitRect[] = [];
  let hoverId: string | undefined;
  let accent: { at: number; word: number } | undefined;
  const outlines = new WeakMap<Sprite, { word: number; out: Sprite }>();
  const accentWord = (now: number): number => {
    if (accent && now - accent.at < 1000) return accent.word;
    let hex = "#7c5cff";
    try {
      const css = getComputedStyle(canvas).getPropertyValue("--interactive-accent").trim();
      const probe = document.createElement("canvas").getContext("2d");
      if (probe && css) {
        probe.fillStyle = "#000000";
        probe.fillStyle = css;
        if (/^#[0-9a-f]{6}$/i.test(String(probe.fillStyle))) hex = String(probe.fillStyle);
      }
    } catch {
      // keep the fallback accent
    }
    accent = { at: now, word: colourWord(hex) };
    return accent.word;
  };
  const toBase = (px: number, py: number): { bx: number; by: number } => {
    const scale = scaleNow();
    const { ox, oy } = origin(scale);
    return { bx: (px - ox) / scale, by: (py - oy) / scale };
  };

  /** Smallest scale at which the whole room fits the canvas. */
  /** Offered zoom levels: none so far out that the view would show past the grounds. */
  const levels = (): number[] => zoomLevels(canvas.width, canvas.height);
  /** Auto zoom: the smallest whole zoom at which the room is at least as wide as the canvas. */
  const scaleNow = (): number => {
    const lv = levels();
    const lo = lv[0] ?? 1;
    if (cam.zoom > 0) return Math.max(lo, Math.min(MAX_ZOOM, cam.zoom));
    return Math.min(MAX_ZOOM, Math.max(lo, Math.ceil(canvas.width / ROOM_W)));
  };
  /**
   * Keeps the view's edges inside the grounds. (It once pinned the view whenever the room fit, so a drag did nothing;
   * the grounds are larger than any offered view, so there is always room to pan.)
   */
  const clampCam = (): void => {
    const scale = scaleNow();
    Object.assign(cam, clampCamera(cam, canvas.width / scale, canvas.height / scale));
  };
  const origin = (scale: number): { ox: number; oy: number } => ({
    ox: Math.round(canvas.width / 2 - cam.cx * scale),
    oy: Math.round(canvas.height / 2 - cam.cy * scale),
  });

  return {
    draw(snap, now) {
      const W = canvas.width, H = canvas.height;
      clampCam();
      const scale = scaleNow();
      const { ox, oy } = origin(scale);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.fillStyle = GRASS_FILL;
      g.fillRect(0, 0, W, H);
      g.setTransform(scale, 0, 0, scale, ox, oy);

      // visible rect in base pixels
      const vx0 = -ox / scale, vy0 = -oy / scale, vx1 = (W - ox) / scale, vy1 = (H - oy) / scale;
      const inView = (sx: number, sy: number): boolean =>
        sx >= vx0 - 100 && sx <= vx1 + 100 && sy >= vy0 - 40 && sy <= vy1 + 150;
      const cx0 = Math.max(0, Math.floor(vx0)), cy0 = Math.max(0, Math.floor(vy0));
      const cx1 = Math.min(ROOM_W, Math.ceil(vx1)), cy1 = Math.min(ROOM_H, Math.ceil(vy1));
      // the grounds: visible part of the world rect (room box plus EXT_PX on each side)
      grounds ??= bakeGrounds();
      const gx0 = Math.max(-EXT_PX, Math.floor(vx0)), gy0 = Math.max(-EXT_PX, Math.floor(vy0));
      const gx1 = Math.min(ROOM_W + EXT_PX, Math.ceil(vx1)), gy1 = Math.min(ROOM_H + EXT_PX, Math.ceil(vy1));
      const groundsIn = gx1 > gx0 && gy1 > gy0;
      if (groundsIn) g.drawImage(grounds.back, gx0 + EXT_PX, gy0 + EXT_PX, gx1 - gx0, gy1 - gy0, gx0, gy0, gx1 - gx0, gy1 - gy0);
      staticLayer ??= bakeStatic();
      if (cx1 > cx0 && cy1 > cy0) g.drawImage(staticLayer, cx0, cy0, cx1 - cx0, cy1 - cy0, cx0, cy0, cx1 - cx0, cy1 - cy0);

      const seated = new Set<number>();
      for (const c of snap.chars) if (c.pose === "sit-type") seated.add(seatKey(c.x, c.y));
      const evening = eveningOn(opts.dark, opts.light);
      const ctx: Ctx = { snap, now, flickerA: Math.floor(now / 250) % 2 === 0, seated, ledRate, toys, displays, evening };
      const rects: HitRect[] = [];
      sink = { rects, target: undefined };
      try {
        for (const st of buildDrawList(props, seats, snap, now, inView)) {
          sink.target = st.target;
          st.draw(g, ctx);
        }
      } finally {
        sink = null;
      }
      if (groundsIn) g.drawImage(grounds.front, gx0 + EXT_PX, gy0 + EXT_PX, gx1 - gx0, gy1 - gy0, gx0, gy0, gx1 - gx0, gy1 - gy0);
      hits = rects;
      if (hoverId !== undefined) {
        const word = accentWord(now);
        for (const r of rects) {
          if (r.target?.id !== hoverId) continue;
          let o = outlines.get(r.sprite);
          if (!o || o.word !== word) {
            o = { word, out: outlineSprite(r.sprite, word) };
            outlines.set(r.sprite, o);
          }
          g.drawImage(bake(o.out, r.flip), r.x - 1, r.y - 1);
        }
      }

      if (evening) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = "multiply";
        g.fillStyle = eveningTint(opts.brightness);
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = "source-over";
        g.setTransform(scale, 0, 0, scale, ox, oy);
        if (pools?.brightness !== opts.brightness) pools = { brightness: opts.brightness, canvas: bakePools(opts.brightness) };
        if (cx1 > cx0 && cy1 > cy0) {
          g.globalCompositeOperation = "lighter";
          g.drawImage(pools.canvas, cx0, cy0, cx1 - cx0, cy1 - cy0, cx0, cy0, cx1 - cx0, cy1 - cy0);
          g.globalCompositeOperation = "source-over";
        }
        drawGlows(g, ctx, inView);
      }

      const bob = Math.floor((1 + Math.sin(now / 220)) / 2);
      const boss = project(OFFICE_LAYOUT.bossSeat.x + 0.5, OFFICE_LAYOUT.bossSeat.y + 0.5);
      const tags = new Map<string, Sprite>();
      const boxes: TagBox[] = [];
      for (const c of snap.chars) {
        const { sx, sy } = project(c.x, c.y);
        if (!inView(sx, sy) || !opts.nameTags || c.visitor) continue;
        const t = nameTag(c.name.toUpperCase().replace(/[^A-Z0-9\-_.#]/g, "").slice(0, 12) || "?");
        tags.set(c.key, t);
        const top = sy + 2 - (c.role === "intern" ? 21 : 28) - t.h - 2;
        boxes.push({ id: c.key, x: sx - Math.floor(t.w / 2), y: top, w: t.w, h: t.h, prio: sy });
      }
      if (opts.nameTags && inView(boss.sx, boss.sy)) {
        const t = nameTag("BOSS");
        tags.set("boss", t);
        boxes.push({ id: "boss", x: boss.sx - Math.floor(t.w / 2), y: boss.sy - 38 - t.h, w: t.w, h: t.h, prio: boss.sy });
      }
      const nudge = placeTags(boxes);
      for (const b of boxes) {
        const dy = nudge.get(b.id);
        const t = tags.get(b.id);
        if (dy !== null && dy !== undefined && t) drawSprite(g, t, b.x, b.y + dy);
      }
      for (const c of snap.chars) {
        const { sx, sy } = project(c.x, c.y);
        if (!inView(sx, sy) || c.bubble !== "!") continue;
        const b = boxes.find((q) => q.id === c.key);
        const top = b ? b.y + (nudge.get(b.id) ?? 0) : sy + 2 - (c.role === "intern" ? 21 : 28);
        drawSprite(g, BUBBLE, sx - 3, top - BUBBLE.h - 1 - bob);
      }
    },
    resize(width, height) {
      canvas.width = Math.max(1, Math.floor(width));
      canvas.height = Math.max(1, Math.floor(height));
    },
    setOptions(next) {
      Object.assign(opts, next);
    },
    panBy(dx, dy) {
      const scale = scaleNow();
      cam.cx -= dx / scale;
      cam.cy -= dy / scale;
      clampCam();
    },
    zoomAt(steps, px, py) {
      const from = scaleNow();
      const lv = levels();
      const to = steps > 0 ? lv.find((z) => z > from + 1e-6) : [...lv].reverse().find((z) => z < from - 1e-6);
      if (to === undefined) return;
      // keep the room point under (px, py) fixed
      const { ox, oy } = origin(from);
      const rx = (px - ox) / from, ry = (py - oy) / from;
      cam.zoom = to;
      cam.cx = rx - (px - canvas.width / 2) / to;
      cam.cy = ry - (py - canvas.height / 2) / to;
      clampCam();
    },
    camera() {
      return { ...cam };
    },
    setDisplays(d) {
      displays = d;
    },
    setLedRate(rate) {
      if (Number.isFinite(rate)) ledRate = Math.min(8, Math.max(0.1, rate));
    },
    pick(px, py) {
      const { bx, by } = toBase(px, py);
      const r = pickRect(hits, bx, by);
      const bounds = r?.target ? targetBounds(hits, r.target.id) : undefined;
      return r?.target && bounds ? { target: r.target, bounds } : undefined;
    },
    find(type) {
      const r = hits.find((q) => q.target?.type === type);
      const bounds = r?.target ? targetBounds(hits, r.target.id) : undefined;
      return r?.target && bounds ? { target: r.target, bounds } : undefined;
    },
    setHover(id) {
      hoverId = id;
    },
    toCss(sx, sy) {
      const scale = scaleNow();
      const { ox, oy } = origin(scale);
      const k = canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
      return { x: (ox + sx * scale) / k, y: (oy + sy * scale) / k };
    },
    setCamera(next) {
      if (typeof next.cx === "number" && Number.isFinite(next.cx)) cam.cx = next.cx;
      if (typeof next.cy === "number" && Number.isFinite(next.cy)) cam.cy = next.cy;
      const want = next.zoom;
      if (typeof want === "number" && Number.isFinite(want)) {
        cam.zoom = want <= 0 ? 0 : ZOOM_LEVELS.reduce((best, z) => (Math.abs(z - want) < Math.abs(best - want) ? z : best), 1 as number);
      }
    },
  };
}
