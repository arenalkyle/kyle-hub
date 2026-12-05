import { describe, expect, it } from "vitest";
import type { FurnitureKind } from "../../../../core/domain/office";
import { OFFICE_LAYOUT } from "../../../../core/domain/office";
import { FURN_PAL } from "./palette";
import { loungeSeatLayers, propArt, PROP_KINDS, areaPixel } from "./propgen";
import { placeholderArt } from "./placeholder";
import type { SpriteArt } from "./furniture";

/** Exhaustive by type: adding a FurnitureKind without listing how it is drawn fails the build. */
const HOW: Record<FurnitureKind, "tile" | "none" | "seat" | "kit" | "desk"> = {
  plant: "kit", bookshelf: "kit", filing: "kit", cooler: "tile", standingDesk: "tile",
  door: "none", drop: "none", rug: "none", bossDesk: "desk", bossSeat: "seat", desk: "desk", chair: "seat", stool: "seat",
  sofa: "seat", beanBag: "seat",
  coffeeTable: "kit", tv: "kit", pingPong: "kit", arcade: "kit", foosball: "kit", vending: "kit", coffeeMachine: "kit", fridge: "kit",
  whiteboard: "kit", reception: "kit", copier: "kit", printer: "kit", crt: "kit", tower: "kit", corkBoard: "kit", partition: "kit", server: "kit",
  rotaryPhone: "kit", inTray: "kit", cables: "kit",
};

const dimsOf = (a: SpriteArt): { w: number; h: number } => ({ w: a.rows[0]?.length ?? 0, h: a.rows.length });

function checkArt(name: string, a: SpriteArt): void {
  const { w, h } = dimsOf(a);
  expect(h, name).toBeGreaterThan(4);
  expect(a.rows.every((r) => r.length === w), `${name} rectangular`).toBe(true);
  expect(a.ax, name).toBeGreaterThanOrEqual(0);
  expect(a.ax, name).toBeLessThan(w);
  expect(a.ay, name).toBeGreaterThanOrEqual(0); // wall-mounted props hang above their floor anchor, so ay may exceed h
  const pal = { ...FURN_PAL, ...(a.pal ?? {}) };
  for (const r of a.rows) for (const c of r) if (c !== ".") expect(pal[c], `${name} slot ${c.charCodeAt(0)}`).toBeDefined();
  for (const [slot, colour] of Object.entries(pal)) expect(colour, `${name} palette ${slot} is opaque #rrggbb`).toMatch(/^#[0-9a-f]{6}$/i);
}

describe("prop art", () => {
  it("every placed kit kind has art at its placed size", () => {
    for (const p of OFFICE_LAYOUT.placements) {
      if (HOW[p.kind] !== "kit") continue;
      const art = propArt(p.kind, p.w, p.h, p.y === 0) ?? placeholderArt(p.kind, p.w, p.h, p.y === 0);
      expect(art, `${p.kind} ${p.w}x${p.h}`).toBeDefined();
      checkArt(`${p.kind}@${p.x},${p.y}`, art as SpriteArt);
    }
  });

  it("every kit kind has a generator or placeholder", () => {
    for (const [kind, how] of Object.entries(HOW)) {
      if (how !== "kit") continue;
      const k = kind as FurnitureKind;
      expect(PROP_KINDS.has(k) || placeholderArt(k, 2, 1, false) !== undefined, kind).toBe(true);
    }
  });

  it("every v2 kind in the shipped room is drawn by a kit generator, not a placeholder", () => {
    for (const k of ["sofa", "beanBag"] as const) expect(loungeSeatLayers(k, k === "sofa" ? 3 : 1, 1, "NE").back.rows.length).toBeGreaterThan(4);
    for (const kind of ["coffeeTable", "tv", "pingPong", "arcade", "foosball", "vending", "coffeeMachine", "fridge", "whiteboard", "reception", "copier", "printer", "crt", "tower", "corkBoard", "server", "rotaryPhone", "inTray", "cables", "bookshelf", "filing", "plant"] as const) {
      expect(PROP_KINDS.has(kind), kind).toBe(true);
    }
  });

  it("lounge seat layers share size and anchor and use opaque palettes", () => {
    for (const [kind, w] of [["sofa", 3], ["beanBag", 1]] as const) {
      const l = loungeSeatLayers(kind, w, 1, "NE", 2);
      expect(l.front).toBeDefined();
      const front = l.front as SpriteArt;
      expect(dimsOf(l.back)).toEqual(dimsOf(front));
      expect([l.back.ax, l.back.ay]).toEqual([front.ax, front.ay]);
      checkArt(`${kind} back`, l.back);
      checkArt(`${kind} front`, front);
    }
  });

  it("TV, arcade, whiteboard, cork board, CRT and servers expose their drawable areas", () => {
    const area = (kind: FurnitureKind, w: number, h: number, name: string): NonNullable<SpriteArt["areas"]>[string] => {
      const a = propArt(kind, w, h, false)?.areas?.[name];
      expect(a, `${kind}.${name}`).toBeDefined();
      return a as NonNullable<SpriteArt["areas"]>[string];
    };
    const tv = area("tv", 3, 1, "screen");
    expect(tv.w).toBeGreaterThan(30);
    expect(tv.h).toBeGreaterThan(15);
    expect(tv.skew).toBe(0.5);
    expect(area("arcade", 1, 1, "screen").w).toBeGreaterThan(3);
    expect(area("whiteboard", 4, 1, "score").w).toBeGreaterThan(8);
    expect(area("corkBoard", 2, 1, "board").w).toBeGreaterThan(20);
    expect(area("crt", 1, 1, "screen").w).toBeGreaterThan(4);
    const leds = propArt("server", 4, 1, true)?.points?.leds ?? [];
    expect(leds.length).toBe(4 * 7 * 2);
    expect(propArt("corkBoard", 2, 1, true)?.points?.notes?.length ?? 0).toBeGreaterThan(4);
  });

  it("area cells stay inside the sprite", () => {
    const art = propArt("tv", 3, 1, false) as SpriteArt;
    const a = (art.areas as NonNullable<SpriteArt["areas"]>).screen as NonNullable<SpriteArt["areas"]>[string];
    for (const [i, j] of [[0, 0], [a.w - 1, 0], [0, a.h - 1], [a.w - 1, a.h - 1]] as const) {
      const p = areaPixel(a, art.ax, art.ay, i, j);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(art.rows[0]?.length ?? 0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(art.rows.length);
    }
  });

  it("multi-tile bookshelves and filing rows are one sprite spanning the whole placement (no per-tile seams)", () => {
    for (const kind of ["bookshelf", "filing"] as const) {
      const one = propArt(kind, 1, 1, true) as SpriteArt;
      const four = propArt(kind, 4, 1, true) as SpriteArt;
      // each extra tile along u widens the sprite by 16 px
      expect(dimsOf(four).w - dimsOf(one).w, kind).toBe(48);
    }
  });
});

describe("chair layers", () => {
  it("the far armrest is in the back layer, so nothing in front reaches above the near arm (the boss's face stays visible)", async () => {
    const { chairLayers, LEATHER_SEAT_Z } = await import("./chairgen");
    for (const dir of ["SE", "SW"] as const) {
      const front = chairLayers("leather", dir).front as SpriteArt;
      const top = front.rows.findIndex((r) => /[^.]/.test(r));
      // near arm top is LEATHER_SEAT_Z + 6 above the anchor, plus its outline; the far arm would be ~6 px higher
      expect(front.ay - top, dir).toBeLessThanOrEqual(LEATHER_SEAT_Z + 6 + 2);
    }
  });
});
