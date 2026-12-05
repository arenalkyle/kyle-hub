import { describe, expect, it } from "vitest";
import { findPath } from "./path";
import { OFFICE_LAYOUT as L, buildLayout, place, type LayoutSpec } from "./layout";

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
      expect(d.facing).toBe("NE");
      expect(d.seatDir).toBe("NE");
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
    // (1, 1) is behind the boss desk and sealed, so the first bookshelf has no access tile
    expect(at("bookshelf")).toEqual([{ x: 3, y: 1 }, { x: 4, y: 1 }]);
    expect(at("filing")).toEqual([{ x: 6, y: 1 }, { x: 7, y: 1 }]);
    expect(at("server")).toEqual([{ x: 24, y: 1 }, { x: 25, y: 1 }, { x: 26, y: 1 }, { x: 27, y: 1 }]);
    expect(at("cooler")).toEqual([{ x: 29, y: 1 }]);
    expect(L.pois.every((p) => p.dir === "NE")).toBe(true);
  });

  it("blocks furniture and the outside of the grid, not floor, door or drop", () => {
    expect(L.blocked(0, 0)).toBe(true); // plant
    expect(L.blocked(2, 1)).toBe(true); // boss desk
    expect(L.blocked(1, 2)).toBe(true); // boss seat: never pathed through by others
    expect(L.blocked(0, 2)).toBe(true); // sealed behind the boss desk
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

  it("keeps everything behind the boss desk unreachable", () => {
    const { bossDesk: b } = L;
    for (let y = b.y; y < b.y + b.h; y++) for (let x = 0; x < b.x; x++) expect(L.blocked(x, y)).toBe(true);
    // flood fill from the drop point: nothing reachable lies behind the desk
    const seen = new Set<string>([`${L.drop.x},${L.drop.y}`]);
    const queue = [L.drop];
    while (queue.length > 0) {
      const t = queue.pop();
      if (!t) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: t.x + dx, y: t.y + dy };
        if (L.blocked(n.x, n.y) || seen.has(`${n.x},${n.y}`)) continue;
        seen.add(`${n.x},${n.y}`);
        queue.push(n);
      }
    }
    for (const k of seen) {
      const [x, y] = k.split(",").map(Number) as [number, number];
      expect(x < b.x && y >= b.y && y < b.y + b.h).toBe(false);
    }
    expect(seen.has(`${L.door.x},${L.door.y}`)).toBe(true);
    const there = findPath(L.door, L.drop, (t) => !L.blocked(t.x, t.y));
    const back = findPath(L.drop, L.door, (t) => !L.blocked(t.x, t.y));
    expect(there?.length).toBeGreaterThan(0);
    expect(back?.length).toBeGreaterThan(0);
  });

  it("has two floor layers: materials with deterministic variants", () => {
    expect(L.floor(0, 2)).toBe("bossWood");
    expect(L.floor(29, 1)).toBe("tile");
    expect(L.floor(10, 10)).toBe("wood");
    for (let y = 0; y < L.height; y++) {
      for (let x = 0; x < L.width; x++) {
        expect(L.floorVariant(x, y)).toBe(L.floorVariant(x, y));
        expect([0, 1, 2]).toContain(L.floorVariant(x, y));
      }
    }
    expect(new Set(Array.from({ length: 40 }, (_, i) => L.floorVariant(i, 3))).size).toBe(3);
    expect(L.zoneAt(0, 0)?.kind).toBe("boss");
  });

  it("supports multi-tile placements, SW desks, lounge seats and ping-pong spots", () => {
    const floor = Array.from({ length: 12 }, () => ".".repeat(16));
    const spec: LayoutSpec = {
      floor,
      placements: [
        // pod of 2: SW desk (seat north) stacked on a NE desk (seat south)
        place("desk", 4, 5, 2, 1, "SW"),
        place("desk", 4, 6, 2, 1, "NE"),
        place("sofa", 1, 8, 3, 1, "NE"),
        place("pingPong", 8, 8, 3, 2),
        place("bossDesk", 2, 1, 1, 3),
        place("bossSeat", 1, 2),
        place("door", 7, 0),
        place("drop", 3, 2),
      ],
      zones: [],
      sealed: [],
      door: { x: 7, y: 0 },
      drop: { x: 3, y: 2 },
    };
    const m = buildLayout(spec);
    const [sw, ne] = m.desks;
    expect(sw?.facing).toBe("SW");
    expect(sw?.seat).toEqual({ x: 4, y: 4 });
    expect(sw?.stool).toEqual({ x: 5, y: 4 });
    expect(ne?.seat).toEqual({ x: 4, y: 7 });
    expect(m.blocked(5, 6)).toBe(true);
    expect(m.blocked(4, 4)).toBe(false);
    expect(m.loungeSeats.map((s) => s.tile)).toEqual([{ x: 1, y: 8 }, { x: 2, y: 8 }, { x: 3, y: 8 }]);
    expect(m.pingPong[0]?.players.map((p) => p.tile)).toEqual([{ x: 7, y: 9 }, { x: 11, y: 9 }]);
    expect(m.blocked(9, 9)).toBe(true);
  });
});
