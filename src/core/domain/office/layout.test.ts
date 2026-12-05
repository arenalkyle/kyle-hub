import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT as L } from "./layout";

describe("office layout", () => {
  it("is 32 by 20 with the door, spawn, drop and boss seat in place", () => {
    expect([L.width, L.height]).toEqual([32, 20]);
    expect(L.door).toEqual({ x: 16, y: 0 });
    expect(L.spawn).toEqual({ x: 16, y: -1 });
    expect(L.drop).toEqual({ x: 3, y: 2 });
    expect(L.bossSeat).toEqual({ x: 1, y: 2 });
  });

  it("has 15 desks with seat and stool beside, in reading order", () => {
    const want = [6, 11, 16].flatMap((y) => [8, 13, 18, 23, 28].map((x) => ({ x, y })));
    expect(L.desks.map((d) => d.desk)).toEqual(want);
    for (const d of L.desks) {
      expect(d.seat).toEqual({ x: d.desk.x, y: d.desk.y + 1 });
      expect(d.stool).toEqual({ x: d.desk.x + 1, y: d.desk.y + 1 });
      expect(L.blocked(d.seat.x, d.seat.y)).toBe(false);
      expect(L.blocked(d.stool.x, d.stool.y)).toBe(false);
    }
  });

  it("has 8 standing slots at the standing desks with stand tiles to their east", () => {
    expect(L.standing.map((s) => s.stand)).toEqual([6, 7, 8, 9, 10, 11, 12, 13].map((y) => ({ x: 1, y })));
    for (const s of L.standing) {
      expect(s.desk.x).toBe(0);
      expect(L.blocked(s.desk.x, s.desk.y)).toBe(true);
      expect(L.blocked(s.stand.x, s.stand.y)).toBe(false);
    }
  });

  it("places POI access tiles on the walkable tile south of each item", () => {
    const at = (kind: string) => L.pois.filter((p) => p.kind === kind).map((p) => p.tile);
    expect(at("bookshelf")).toEqual([{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }]);
    expect(at("filing")).toEqual([{ x: 6, y: 1 }, { x: 7, y: 1 }]);
    expect(at("server")).toEqual([{ x: 24, y: 1 }, { x: 25, y: 1 }, { x: 26, y: 1 }, { x: 27, y: 1 }]);
    expect(at("cooler")).toEqual([{ x: 29, y: 1 }]);
    expect(L.pois.every((p) => p.dir === "NE")).toBe(true);
  });

  it("blocks furniture and the outside of the grid, not floor, door or drop", () => {
    expect(L.blocked(0, 0)).toBe(true); // plant
    expect(L.blocked(2, 1)).toBe(true); // boss desk
    expect(L.blocked(1, 2)).toBe(true); // boss seat: never pathed through by others
    expect(L.blocked(16, 0)).toBe(false); // door
    expect(L.blocked(3, 2)).toBe(false); // drop
    expect(L.blocked(-1, 4)).toBe(true);
    expect(L.blocked(16, -1)).toBe(true);
  });

  it("lists furniture by kind for the renderer", () => {
    const count = (kind: string) => L.furniture.filter((f) => f.kind === kind).length;
    expect(count("desk")).toBe(30);
    expect(count("chair")).toBe(15);
    expect(count("stool")).toBe(15);
    expect(count("standingDesk")).toBe(8);
    expect(count("bossDesk")).toBe(3);
    expect(count("bookshelf")).toBe(4);
    expect(count("server")).toBe(4);
    expect(count("cooler")).toBe(1);
    expect(count("plant")).toBe(9);
  });

  it("derives plant spots as walkable neighbours of plants", () => {
    expect(L.plantSpots.length).toBeGreaterThan(0);
    for (const t of L.plantSpots) expect(L.blocked(t.x, t.y)).toBe(false);
  });
});
