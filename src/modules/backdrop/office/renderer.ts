import { OFFICE_LAYOUT, type OfficeSnapshot } from "../../../core/domain/office";
import { FURNITURE_ART, type SpriteArt } from "./art/furniture";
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
}

export interface OfficeRenderer {
  draw(snapshot: OfficeSnapshot, nowMs: number): void;
  resize(width: number, height: number): void;
  setOptions(next: Partial<RendererOptions>): void;
}

/** Base canvas size in pixels: the room plus a margin. */
export const ROOM_W = 496;
export const ROOM_H = 296;
const OX = 200;
const OY = 56;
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
  g.drawImage(bake(s, flip), Math.round(sx - art.ax), Math.round(sy - art.ay));
}

function drawSprite(g: CanvasRenderingContext2D, s: Sprite, x: number, y: number, flip = false): void {
  g.drawImage(bake(s, flip), Math.round(x), Math.round(y));
}

interface Entry {
  /** Depth key: footprint centre x + y. */
  key: number;
  /** Tie-break at equal key: props (0) before characters (1). */
  pri: number;
  draw(g: CanvasRenderingContext2D): void;
}

const tagCache = new Map<string, Sprite>();
function nameTag(name: string): Sprite {
  const hit = tagCache.get(name);
  if (hit) return hit;
  const s = sprite(nameTagRows(name), TAG_PAL);
  tagCache.set(name, s);
  return s;
}

function propEntries(snap: OfficeSnapshot, now: number): Entry[] {
  const out: Entry[] = [];
  const seated = (x: number, y: number): boolean =>
    snap.chars.some((c) => c.pose === "sit-type" && Math.floor(c.x) === x && Math.floor(c.y) === y);
  const flickerA = Math.floor(now / 250) % 2 === 0;
  for (const f of OFFICE_LAYOUT.furniture) {
    const cx = f.x + 0.5, cy = f.y + 0.5;
    const { sx, sy } = project(cx, cy);
    const add = (name: string, draw?: (g: CanvasRenderingContext2D) => void): void => {
      out.push({ key: cx + cy, pri: 0, draw: draw ?? ((g) => drawProp(g, name, sx, sy)) });
    };
    switch (f.kind) {
      case "plant": add("plant"); break;
      case "bookshelf": add("bookshelf"); break;
      case "filing": add("filing"); break;
      case "server": add(Math.floor(now / 500) % 2 === 0 ? "server_a" : "server_b"); break;
      case "cooler": add("cooler"); break;
      case "chair": add("chair_NE"); break;
      case "stool": add("stool"); break;
      case "bossSeat": add("chair_SE"); break;
      case "standingDesk": {
        const name = seated(f.x + 1, f.y) ? (flickerA ? "standing_a" : "standing_b") : "standing_off";
        const p = project(f.x + 0.5, f.y + 0.5);
        out.push({ key: f.x + f.y + 1, pri: 0, draw: (g) => drawProp(g, name, p.sx, p.sy) });
        break;
      }
      default:
        break;
    }
  }
  for (const d of OFFICE_LAYOUT.desks) {
    const name = seated(d.seat.x, d.seat.y) ? (flickerA ? "desk_a" : "desk_b") : "desk_off";
    const p = project(d.desk.x + 1, d.desk.y + 0.5);
    out.push({ key: d.desk.x + d.desk.y + 1.5, pri: 0, draw: (g) => drawProp(g, name, p.sx, p.sy) });
  }
  // boss desk: one 1x3 desk at x = 2; its papers sit on the top
  const boss = project(2.5, 2.5);
  const bossName = snap.boss.pose === "receive" || flickerA ? "bossDesk_a" : "bossDesk_b";
  const papers = snap.boss.papers > 0 ? `papers_${Math.min(snap.boss.papers, 12)}` : null;
  out.push({
    key: 5,
    pri: 0,
    draw: (g) => {
      drawProp(g, bossName, boss.sx, boss.sy);
      if (papers) drawProp(g, papers, boss.sx, boss.sy);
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
      draw: (g) => {
        drawSprite(g, s, x, y, flip);
        if (c.carrying && c.pose === "walk") drawSprite(g, PAPER_HELD, sx + (flip ? -9 : 5), sy - 12 + bob, flip);
      },
    });
  }
  const bossView: View = "SE";
  const bossPose = snap.boss.pose === "receive" ? "hand-over" : "sit-type";
  const bs = characterSprite("boss", BOSS_LOOK, bossView, bossPose, Math.floor(now / 250));
  const bp = project(1.5, 2.5);
  out.push({
    key: 4,
    pri: 1,
    draw: (g) => drawSprite(g, bs, bp.sx - Math.floor(bs.w / 2), bp.sy - bs.h + 2 - BOSS_SEAT_LIFT),
  });
  return out;
}

function drawWalls(g: CanvasRenderingContext2D): void {
  for (let x = 0; x < 18; x++) {
    const kind = x === 12 ? WALLS.right.door : x === 3 || x === 10 ? WALLS.right.window : x === 6 ? WALLS.right.clock : WALLS.right.plain;
    drawSprite(g, kind, OX + 16 * x, OY + 8 * x - WALL_RISE);
  }
  for (let y = 0; y < 12; y++) {
    const kind = y === 2 || y === 8 ? WALLS.left.window : WALLS.left.plain;
    drawSprite(g, kind, OX - 16 * y - 16, OY + 8 * y - LEFT_WALL_RISE);
  }
}

function drawFloor(g: CanvasRenderingContext2D): void {
  for (let y = 0; y < 12; y++) for (let x = 0; x < 18; x++) {
    const { sx, sy } = project(x, y);
    drawSprite(g, (x + y) % 2 === 0 ? FLOOR.a : FLOOR.b, sx - 16, sy);
  }
  // doormat in front of the entrance (tile 12, 0)
  const door = project(12, 0);
  drawSprite(g, DOORMAT, door.sx - 16, door.sy);
}

/** Evening lighting: glow spots at monitors, boss monitor and server LEDs. */
function drawGlows(g: CanvasRenderingContext2D): void {
  g.globalCompositeOperation = "lighter";
  const spot = (x: number, y: number, r: number, colour: string): void => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, colour);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (const d of OFFICE_LAYOUT.desks) {
    const p = project(d.desk.x + 0.65, d.desk.y + 0.2);
    spot(p.sx, p.sy - 27, 14, "rgba(70,150,210,0.45)");
  }
  const b = project(2.4, 1.4);
  spot(b.sx, b.sy - 28, 12, "rgba(70,150,210,0.4)");
  for (const f of OFFICE_LAYOUT.furniture) {
    if (f.kind !== "server") continue;
    const p = project(f.x + 0.5, f.y + 0.5);
    spot(p.sx - 4, p.sy - 30, 5, "rgba(120,255,160,0.55)");
    spot(p.sx + 4, p.sy - 26, 4, "rgba(255,190,80,0.5)");
  }
  g.globalCompositeOperation = "source-over";
}

export function createOfficeRenderer(canvas: HTMLCanvasElement, initial: RendererOptions): OfficeRenderer {
  const g = canvas.getContext("2d");
  if (!g) throw new Error("office renderer: 2d context unavailable");
  const opts: RendererOptions = { ...initial };

  return {
    draw(snap, now) {
      const W = canvas.width, H = canvas.height;
      const fit = Math.min(W / ROOM_W, H / ROOM_H);
      const scale = fit >= 1 ? Math.floor(fit) : fit;
      const ox = Math.round((W - ROOM_W * scale) / 2), oy = Math.round((H - ROOM_H * scale) / 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.fillStyle = FLOOR_DARKEST;
      g.fillRect(0, 0, W, H);
      g.setTransform(scale, 0, 0, scale, ox, oy);

      drawFloor(g);
      drawWalls(g);
      const entries = [...propEntries(snap, now), ...charEntries(snap, now)];
      entries.sort((a, b) => a.key - b.key || a.pri - b.pri);
      for (const e of entries) e.draw(g);

      if (opts.dark) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = "multiply";
        g.fillStyle = "#4b5c96";
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = "source-over";
        g.setTransform(scale, 0, 0, scale, ox, oy);
        drawGlows(g);
      }

      const bob = Math.floor((1 + Math.sin(now / 220)) / 2);
      const boss = project(1.5, 2.5);
      for (const c of snap.chars) {
        const { sx, sy } = project(c.x, c.y);
        let top = sy + 2 - (c.role === "intern" ? 21 : 28);
        if (opts.nameTags) {
          const t = nameTag(c.name.toUpperCase().replace(/[^A-Z0-9\-_.#]/g, "").slice(0, 12) || "?");
          top -= t.h + 2;
          drawSprite(g, t, sx - Math.floor(t.w / 2), top);
        }
        if (c.bubble === "!") drawSprite(g, BUBBLE, sx - 3, top - BUBBLE.h - 1 - bob);
      }
      if (opts.nameTags) {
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
  };
}
