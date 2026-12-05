import { OFFICE_LAYOUT, type FurnitureKind, type OfficeSnapshot } from "../../../core/domain/office";
import { FURNITURE_ART, type SpriteArt } from "./art/furniture";
import { DESK_VARIANTS } from "./art/deskgen";
import { placeholderBitmap } from "./art/placeholder";
import { nameTagRows, TAG_PAL } from "./art/font";
import {
  FLOOR_A, FLOOR_B, MAT,
  WALL_LEFT, WALL_LEFT_WINDOW,
  WALL_RIGHT, WALL_RIGHT_CLOCK, WALL_RIGHT_DOOR, WALL_RIGHT_WINDOW,
} from "./art/tiles";
import { FLOOR_DARKEST, FLOOR_PAL, FURN_PAL, MAT_PAL, OUTLINE, WALL_PAL } from "./art/palette";
import { BUBBLE_ROWS, PAPER_HELD_ROWS } from "./bubble";
import { bake, sprite, type Palette, type Sprite } from "./pixel";
import { characterSprite, poseFor, type View } from "./sprites";

export interface RendererOptions {
  nameTags: boolean;
  dark: boolean;
  /** Evening light level, 0 (dim) to 1 (no tint). Only applies with `dark`. */
  brightness: number;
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
  setCamera(next: Partial<Camera>): void;
}

const MARGIN = 24;
const MAX_ZOOM = 8;
/** Zoom steps: fractional below 1x, whole above. Levels below "whole room visible" are not offered. */
const ZOOM_LEVELS = [0.5, 0.75, 1, 2, 3, 4, 5, 6, 7, 8] as const;
const GRID_W = OFFICE_LAYOUT.width;
const GRID_H = OFFICE_LAYOUT.height;
/** Floor origin (tile 0, 0) in base pixels: the left wall reaches 16 px per row to the left of it. */
const OX = MARGIN + GRID_H * 16;
const OY = MARGIN + 56;
/** Base canvas size in pixels: the room plus a margin. */
export const ROOM_W = OX + GRID_W * 16 + MARGIN;
export const ROOM_H = OY + (GRID_W + GRID_H) * 8 + MARGIN;
/** Stored cameras with another version (room size or camera model changed) are ignored. */
export const CAMERA_VERSION = `2:${GRID_W}x${GRID_H}`;
/** Wall pieces are 48 px tall; they are drawn so their bottom row sits on the back edge. */
const WALL_RISE = 47;
/** Left wall pieces are mirrored and sheared the other way: their bottom edge is 7 px lower at the outer end. */
const LEFT_WALL_RISE = 46;
/** The boss sits on his chair (seat about 10 px up), so his sprite is lifted to match. */
const BOSS_SEAT_LIFT = 10;
const BOSS_LOOK = { outfit: 0, skin: 0, hairStyle: 0, hairColor: 0 } as const;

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

const FLOOR: Record<"a" | "b", Sprite> = {
  a: cachedSprite("floorA", FLOOR_A, FLOOR_PAL),
  b: cachedSprite("floorB", FLOOR_B, FLOOR_PAL),
};
const WALLS = {
  right: {
    plain: cachedSprite("wrPlain", WALL_RIGHT, WALL_PAL),
    window: cachedSprite("wrWindow", WALL_RIGHT_WINDOW, WALL_PAL),
    clock: cachedSprite("wrClock", WALL_RIGHT_CLOCK, WALL_PAL),
    door: cachedSprite("wrDoor", WALL_RIGHT_DOOR, WALL_PAL),
  },
  left: {
    plain: cachedSprite("wlPlain", WALL_LEFT, WALL_PAL),
    window: cachedSprite("wlWindow", WALL_LEFT_WINDOW, WALL_PAL),
  },
} as const;
const DOORMAT = cachedSprite("doormat", MAT, MAT_PAL);
const BUBBLE = cachedSprite("bubble", BUBBLE_ROWS, { o: OUTLINE, w: "#ffffff", r: "#d9342b" });
const PAPER_HELD = cachedSprite("paperHeld", PAPER_HELD_ROWS, { p: "#fbfaf4", q: "#c9c7bd" });

function furnitureSprite(name: string): { s: Sprite; art: SpriteArt } {
  const art = FURNITURE_ART[name];
  if (!art) throw new Error(`office art: missing furniture ${name}`);
  return { s: cachedSprite(`f_${name}`, art.rows, FURN_PAL), art };
}

/** Draws a prop so that its footprint-centre pixel lands on the projected point (sx, sy). */
function drawProp(g: CanvasRenderingContext2D, name: string, sx: number, sy: number, flip = false): void {
  const { s, art } = furnitureSprite(name);
  g.drawImage(bake(s, flip), Math.round(sx - (flip ? s.w - art.ax : art.ax)), Math.round(sy - art.ay));
}

function drawSprite(g: CanvasRenderingContext2D, s: Sprite, x: number, y: number, flip = false): void {
  g.drawImage(bake(s, flip), Math.round(x), Math.round(y));
}

/** Per-frame draw context. */
interface Ctx {
  snap: OfficeSnapshot;
  now: number;
  flickerA: boolean;
  /** Tiles (y * 1000 + x) with a typing character on them. */
  seated: ReadonlySet<number>;
}

interface Entry {
  /** Depth key: footprint centre x + y. */
  key: number;
  /** Tie-break at equal key: props (0) before characters (1). */
  pri: number;
  /** Anchor in base pixels (footprint centre at floor level), used for view culling. */
  sx: number;
  sy: number;
  draw(g: CanvasRenderingContext2D, c: Ctx): void;
}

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
const TILE_ART = new Set<FurnitureKind>(["plant", "bookshelf", "filing", "server", "cooler", "chair", "stool", "bossSeat", "standingDesk"]);
/** Kinds with no draw entry of their own. */
const NO_ENTRY = new Set<FurnitureKind>(["door", "drop", "rug", "desk", "bossDesk"]);

/**
 * Every prop entry, built once from the layout. Frame-dependent art (screens, LEDs) is resolved inside
 * `draw` from the context, so this list never changes. Depth order is kept (props sort with characters),
 * which is why props are entries and not part of the baked layer.
 */
function buildPropEntries(): Entry[] {
  const out: Entry[] = [];
  const L = OFFICE_LAYOUT;
  for (const p of L.placements) {
    if (NO_ENTRY.has(p.kind)) continue;
    if (TILE_ART.has(p.kind)) {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
        const cx = x + 0.5, cy = y + 0.5;
        const { sx, sy } = project(cx, cy);
        const e = (draw: Entry["draw"], key = cx + cy): void => {
          out.push({ key, pri: 0, sx, sy, draw });
        };
        switch (p.kind) {
          case "plant": e((g) => drawProp(g, "plant", sx, sy)); break;
          case "bookshelf": e((g) => drawProp(g, "bookshelf", sx, sy)); break;
          case "filing": e((g) => drawProp(g, "filing", sx, sy)); break;
          case "cooler": e((g) => drawProp(g, "cooler", sx, sy)); break;
          case "server": e((g, c) => drawProp(g, Math.floor(c.now / 500) % 2 === 0 ? "server_a" : "server_b", sx, sy)); break;
          case "chair":
            // SW-facing seats show the front of the chair (mirrored); real back/front art comes in 24.x
            e((g) => (p.facing === "SW" ? drawProp(g, "chair_SE", sx, sy, true) : drawProp(g, "chair_NE", sx, sy)));
            break;
          case "stool": e((g) => drawProp(g, "stool", sx, sy)); break;
          case "bossSeat": e((g) => drawProp(g, "chair_SE", sx, sy)); break;
          case "standingDesk": {
            const p2 = project(x + 0.5, y + 0.5);
            out.push({
              key: x + y + 1,
              pri: 0,
              sx: p2.sx,
              sy: p2.sy,
              draw: (g, c) => {
                const on = c.seated.has(seatKey(x + 1, y));
                drawProp(g, on ? (c.flickerA ? "standing_a" : "standing_b") : "standing_off", p2.sx, p2.sy);
              },
            });
            break;
          }
          default: break;
        }
      }
      continue;
    }
    const bm = placeholderBitmap(p.kind, p.w, p.h, p.y === 0);
    if (!bm) continue;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const { sx, sy } = project(cx, cy);
    out.push({
      key: cx + cy,
      pri: 0,
      sx,
      sy,
      draw: (g) => g.drawImage(bm.canvas, Math.round(sx - bm.ax), Math.round(sy - bm.ay)),
    });
  }
  for (const d of L.desks) {
    const p = project(d.desk.x + 1, d.desk.y + 0.5);
    out.push({
      key: d.desk.x + d.desk.y + 1.5,
      pri: 0,
      sx: p.sx,
      sy: p.sy,
      draw: (g, c) => {
        const state = c.seated.has(seatKey(d.seat.x, d.seat.y)) ? (c.flickerA ? "a" : "b") : "off";
        drawProp(g, `desk${d.index % DESK_VARIANTS}_${state}`, p.sx, p.sy);
      },
    });
  }
  const bd = L.bossDesk;
  const boss = project(bd.x + bd.w / 2, bd.y + bd.h / 2);
  out.push({
    key: bd.x + bd.w / 2 + bd.y + bd.h / 2,
    pri: 0,
    sx: boss.sx,
    sy: boss.sy,
    draw: (g, c) => {
      const name = c.snap.boss.pose === "receive" || c.flickerA ? "bossDesk_a" : "bossDesk_b";
      drawProp(g, name, boss.sx, boss.sy);
      if (c.snap.boss.papers > 0) drawProp(g, `papers_${Math.min(c.snap.boss.papers, 12)}`, boss.sx, boss.sy);
    },
  });
  return out;
}

function charEntries(snap: OfficeSnapshot, now: number): Entry[] {
  const out: Entry[] = [];
  for (const c of snap.chars) {
    const { sx, sy } = project(c.x, c.y);
    const { view, flip } = poseFor(c.dir);
    const s = characterSprite(c.role, c.look, view, c.pose, c.frame);
    const bob = c.pose === "walk" && c.frame % 2 === 1 ? -1 : 0;
    const x = sx - Math.floor(s.w / 2);
    const y = sy - s.h + 2 + bob;
    out.push({
      key: c.x + c.y,
      pri: 1,
      sx,
      sy,
      draw: (g) => {
        drawSprite(g, s, x, y, flip);
        if (c.carrying && c.pose === "walk") drawSprite(g, PAPER_HELD, sx + (flip ? -9 : 5), sy - 12 + bob, flip);
      },
    });
  }
  const bossPose = snap.boss.pose === "receive" ? "hand-over" : "sit-type";
  const bs = characterSprite("boss", BOSS_LOOK, "SE" satisfies View, bossPose, Math.floor(now / 250));
  const bp = project(OFFICE_LAYOUT.bossSeat.x + 0.5, OFFICE_LAYOUT.bossSeat.y + 0.5);
  out.push({
    key: OFFICE_LAYOUT.bossSeat.x + OFFICE_LAYOUT.bossSeat.y + 1,
    pri: 1,
    sx: bp.sx,
    sy: bp.sy,
    draw: (g) => drawSprite(g, bs, bp.sx - Math.floor(bs.w / 2), bp.sy - bs.h + 2 - BOSS_SEAT_LIFT),
  });
  return out;
}

const CLOCK_X = 9;
function drawWalls(g: CanvasRenderingContext2D): void {
  const doorX = OFFICE_LAYOUT.door.x;
  for (let x = 0; x < GRID_W; x++) {
    const nearDoor = Math.abs(x - doorX) <= 1;
    const kind = x === doorX ? WALLS.right.door
      : x === CLOCK_X ? WALLS.right.clock
      : x % 5 === 3 && !nearDoor ? WALLS.right.window
      : WALLS.right.plain;
    drawSprite(g, kind, OX + 16 * x, OY + 8 * x - WALL_RISE);
  }
  for (let y = 0; y < GRID_H; y++) {
    const kind = y % 5 === 2 ? WALLS.left.window : WALLS.left.plain;
    drawSprite(g, kind, OX - 16 * y - 16, OY + 8 * y - LEFT_WALL_RISE);
  }
}

/** Floor material tints over the base planks (24.1 replaces these with real textures). */
const MATERIAL_TINT: Record<string, [string, number] | undefined> = {
  carpet: ["#35507a", 0.5],
  tile: ["#d6dade", 0.55],
  bossWood: ["#3a2214", 0.55],
  rug: ["#9b3b3b", 0.5],
};

function drawFloor(g: CanvasRenderingContext2D): void {
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const { sx, sy } = project(x, y);
    drawSprite(g, (x + y) % 2 === 0 ? FLOOR.a : FLOOR.b, sx - 16, sy);
    const tint = MATERIAL_TINT[OFFICE_LAYOUT.floor(x, y)];
    if (!tint) continue;
    g.globalAlpha = tint[1] - 0.05 * OFFICE_LAYOUT.floorVariant(x, y) + 0.05;
    g.fillStyle = tint[0];
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + 16, sy + 8);
    g.lineTo(sx, sy + 16);
    g.lineTo(sx - 16, sy + 8);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }
  // doormat in front of the entrance
  const door = project(OFFICE_LAYOUT.door.x, OFFICE_LAYOUT.door.y);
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

/** Floor and walls baked once at base scale (they sit behind everything, so they never need re-sorting). */
function bakeStatic(): HTMLCanvasElement {
  const { canvas, g } = offscreen(ROOM_W, ROOM_H);
  drawFloor(g);
  drawWalls(g);
  return canvas;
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
  grad.addColorStop(1, "rgba(0,0,0,0)");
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

export function createOfficeRenderer(canvas: HTMLCanvasElement, initial: RendererOptions): OfficeRenderer {
  const g = canvas.getContext("2d");
  if (!g) throw new Error("office renderer: 2d context unavailable");
  const opts: RendererOptions = { ...initial };
  const cam: Camera = { cx: ROOM_W / 2, cy: ROOM_H / 2, zoom: 0 };
  let staticLayer: HTMLCanvasElement | undefined;
  let pools: { brightness: number; canvas: HTMLCanvasElement } | undefined;
  const props = buildPropEntries();

  /** Smallest scale at which the whole room fits the canvas. */
  const wholeRoom = (): number => Math.min(canvas.width / ROOM_W, canvas.height / ROOM_H);
  /** Offered zoom levels: from the first one at or below "whole room visible" up to the maximum. */
  const levels = (): number[] => {
    const w = wholeRoom();
    const below = ZOOM_LEVELS.filter((z) => z < w).pop();
    const ok: number[] = ZOOM_LEVELS.filter((z) => z >= w);
    return below === undefined ? ok : [below, ...ok];
  };
  /** Auto zoom: the smallest whole zoom at which the room is at least as wide as the canvas. */
  const scaleNow = (): number => {
    const lv = levels();
    const lo = lv[0] ?? 1;
    if (cam.zoom > 0) return Math.min(MAX_ZOOM, Math.max(lo, cam.zoom));
    return Math.min(MAX_ZOOM, Math.max(lo, Math.ceil(canvas.width / ROOM_W)));
  };
  /** Keeps the view inside the room (centred on an axis where the room is smaller than the view). */
  const clampCam = (): void => {
    const scale = scaleNow();
    const hx = canvas.width / 2 / scale, hy = canvas.height / 2 / scale;
    cam.cx = ROOM_W <= hx * 2 ? ROOM_W / 2 : Math.min(ROOM_W - hx, Math.max(hx, cam.cx));
    cam.cy = ROOM_H <= hy * 2 ? ROOM_H / 2 : Math.min(ROOM_H - hy, Math.max(hy, cam.cy));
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
      g.fillStyle = FLOOR_DARKEST;
      g.fillRect(0, 0, W, H);
      g.setTransform(scale, 0, 0, scale, ox, oy);

      // visible rect in base pixels
      const vx0 = -ox / scale, vy0 = -oy / scale, vx1 = (W - ox) / scale, vy1 = (H - oy) / scale;
      const inView = (sx: number, sy: number): boolean =>
        sx >= vx0 - 100 && sx <= vx1 + 100 && sy >= vy0 - 40 && sy <= vy1 + 150;
      const cx0 = Math.max(0, Math.floor(vx0)), cy0 = Math.max(0, Math.floor(vy0));
      const cx1 = Math.min(ROOM_W, Math.ceil(vx1)), cy1 = Math.min(ROOM_H, Math.ceil(vy1));
      staticLayer ??= bakeStatic();
      if (cx1 > cx0 && cy1 > cy0) g.drawImage(staticLayer, cx0, cy0, cx1 - cx0, cy1 - cy0, cx0, cy0, cx1 - cx0, cy1 - cy0);

      const seated = new Set<number>();
      for (const c of snap.chars) if (c.pose === "sit-type") seated.add(seatKey(c.x, c.y));
      const ctx: Ctx = { snap, now, flickerA: Math.floor(now / 250) % 2 === 0, seated };
      const entries = props.filter((e) => inView(e.sx, e.sy));
      for (const e of charEntries(snap, now)) if (inView(e.sx, e.sy)) entries.push(e);
      entries.sort((a, b) => a.key - b.key || a.pri - b.pri);
      for (const e of entries) e.draw(g, ctx);

      if (opts.dark) {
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
      for (const c of snap.chars) {
        const { sx, sy } = project(c.x, c.y);
        if (!inView(sx, sy)) continue;
        let top = sy + 2 - (c.role === "intern" ? 21 : 28);
        if (opts.nameTags) {
          const t = nameTag(c.name.toUpperCase().replace(/[^A-Z0-9\-_.#]/g, "").slice(0, 12) || "?");
          top -= t.h + 2;
          drawSprite(g, t, sx - Math.floor(t.w / 2), top);
        }
        if (c.bubble === "!") drawSprite(g, BUBBLE, sx - 3, top - BUBBLE.h - 1 - bob);
      }
      if (opts.nameTags && inView(boss.sx, boss.sy)) {
        const t = nameTag("BOSS");
        drawSprite(g, t, boss.sx - Math.floor(t.w / 2), boss.sy - 38 - t.h);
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
