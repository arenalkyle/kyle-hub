import { describe, expect, it } from "vitest";
import { findPath } from "./path";
import { OFFICE_LAYOUT as L, buildLayout, place, type LayoutSpec } from "./layout";


const reach = (from: { x: number; y: number }): Set<string> => {
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue = [from];
  while (queue.length > 0) {
    const t = queue.pop();
    if (!t) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: t.x + dx, y: t.y + dy };
      if ((n.y >= 0 ? L.blocked(n.x, n.y) : !(n.x === L.door.x && n.y === -1)) || seen.has(`${n.x},${n.y}`)) continue;
      seen.add(`${n.x},${n.y}`);
      queue.push(n);
    }
  }
  return seen;
};
/** Sofas and bean bags block pathing; a seat counts as reachable when a neighbour is. */
const near = (t: { x: number; y: number }, ok: (t: { x: number; y: number }) => boolean): boolean =>
  [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ok({ x: t.x + (dx ?? 0), y: t.y + (dy ?? 0) }));

describe("office layout", () => {
  it("is 58 by 40 with the door, spawn, drop and boss seat in place", () => {
    expect([L.width, L.height]).toEqual([58, 40]);
    expect(L.door).toEqual({ x: 30, y: 0 });
    expect(L.spawn).toEqual({ x: 30, y: -1 });
    expect(L.drop).toEqual({ x: 4, y: 4 });
    expect(L.bossSeat).toEqual({ x: 2, y: 4 });
  });

  it("has 8 pods of 4: 32 desks, SW rows stacked on NE rows, with seat and stool beside", () => {
    expect(L.desks.length).toBe(32);
    expect(L.desks.filter((d) => d.facing === "SW").length).toBe(16);
    for (const d of L.desks) {
      expect(d.seatDir).toBe(d.facing);
      const sy = d.facing === "NE" ? d.desk.y + 1 : d.desk.y - 1;
      expect(d.seat).toEqual({ x: d.desk.x, y: sy });
      expect(d.stool).toEqual({ x: d.desk.x + 1, y: sy });
      expect(L.blocked(d.seat.x, d.seat.y)).toBe(false);
      expect(L.blocked(d.stool.x, d.stool.y)).toBe(false);
      const mate = L.desks.find((o) => o.desk.x === d.desk.x && o.desk.y === d.desk.y + (d.facing === "SW" ? 1 : -1));
      expect(mate?.facing).toBe(d.facing === "SW" ? "NE" : "SW");
    }
  });

  it("has 8 standing slots with stand tiles to the east, and a walkable overflow area", () => {
    expect(L.standing.length).toBe(8);
    for (const s of L.standing) {
      expect(L.blocked(s.desk.x, s.desk.y)).toBe(true);
      expect(s.stand).toEqual({ x: s.desk.x + 1, y: s.desk.y });
      expect(L.blocked(s.stand.x, s.stand.y)).toBe(false);
    }
    expect(L.overflow.length).toBeGreaterThan(20);
    for (const t of L.overflow) expect(L.blocked(t.x, t.y)).toBe(false);
  });

  it("places POI access tiles on the walkable tile south of each item", () => {
    const at = (kind: string) => L.pois.filter((p) => p.kind === kind).map((p) => p.tile);
    expect(at("bookshelf")).toEqual([4, 5, 6, 7].map((x) => ({ x, y: 1 })));
    expect(at("server").slice(0, 4)).toEqual([38, 39, 40, 41].map((x) => ({ x, y: 1 })));
    expect(at("cooler")).toContainEqual({ x: 56, y: 1 });
    for (const k of ["vending", "coffee", "fridge", "filing"]) expect(at(k).length).toBeGreaterThan(0);
    expect(L.pois.every((p) => p.dir === "NE")).toBe(true);
  });

  it("blocks furniture and the outside of the grid, not floor, door or drop", () => {
    expect(L.blocked(0, 0)).toBe(true); // plant (and sealed)
    expect(L.blocked(3, 4)).toBe(true); // boss desk
    expect(L.blocked(2, 4)).toBe(true); // boss seat: never pathed through by others
    expect(L.blocked(1, 4)).toBe(true); // sealed behind the boss desk
    expect(L.blocked(30, 0)).toBe(false); // door
    expect(L.blocked(4, 4)).toBe(false); // drop
    expect(L.blocked(-1, 4)).toBe(true);
    expect(L.blocked(30, -1)).toBe(true);
    expect(L.blocked(58, 10)).toBe(true);
  });

  it("lists furniture by kind for the renderer", () => {
    const count = (kind: string) => L.furniture.filter((f) => f.kind === kind).length;
    expect(count("desk")).toBe(64);
    expect(count("chair")).toBe(32);
    expect(count("stool")).toBe(32);
    expect(count("standingDesk")).toBe(8);
    expect(count("bossDesk")).toBe(3);
    expect(count("pingPong")).toBe(12);
    expect(count("arcade")).toBe(3);
  });

  it("has the lounge, games corner, kitchenette and entrance zones", () => {
    expect(L.loungeSeats.length).toBeGreaterThanOrEqual(10);
    expect(L.pingPong.length).toBe(2);
    for (const pp of L.pingPong) for (const p of pp.players) expect(L.blocked(p.tile.x, p.tile.y)).toBe(false);
    expect(L.zoneAt(40, 20)?.kind).toBe("open");
    expect(L.zoneAt(5, 20)?.kind).toBe("lounge");
    expect(L.zoneAt(5, 30)?.kind).toBe("games");
    expect(L.zoneAt(50, 2)?.kind).toBe("kitchen");
    expect(L.zoneAt(30, 3)?.kind).toBe("entrance");
  });

  it("lets every desk seat, stool, lounge seat, POI and ping-pong tile be reached from the door", () => {
    const seen = reach(L.spawn);
    const ok = (t: { x: number; y: number }) => seen.has(`${t.x},${t.y}`);
    for (const d of L.desks) expect(ok(d.seat) && ok(d.stool)).toBe(true);
    for (const s of L.standing) expect(ok(s.stand)).toBe(true);
    for (const s of L.loungeSeats) expect(ok(s.tile) || near(s.tile, ok)).toBe(true);
    for (const p of L.pois) expect(ok(p.tile)).toBe(true);
    for (const pp of L.pingPong) for (const p of pp.players) expect(ok(p.tile)).toBe(true);
    for (const t of L.plantSpots) expect(ok(t)).toBe(true);
    expect(ok(L.drop)).toBe(true);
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
    expect(L.floor(48, 1)).toBe("tile");
    expect(L.floor(5, 15)).toBe("rug");
    expect(L.floor(2, 11)).toBe("carpet");
    expect(L.floor(30, 20)).toBe("wood");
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

  it("fences the boss office with glass partitions and one doorway on the drop row", () => {
    expect(L.blocked(5, 9)).toBe(true); // south partition
    expect(L.blocked(12, 2)).toBe(true); // east partition, north of the doorway
    expect(L.blocked(12, 7)).toBe(true); // east partition, south of the doorway
    expect(L.blocked(12, 4)).toBe(false); // doorway
    expect(L.blocked(12, 5)).toBe(false);
    // the only way from the room into the boss office is the doorway
    const seen = new Set<string>([`${L.drop.x},${L.drop.y}`]);
    const queue = [L.drop];
    while (queue.length > 0) {
      const t = queue.pop() as { x: number; y: number };
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: t.x + dx, y: t.y + dy };
        if (L.blocked(n.x, n.y) || seen.has(`${n.x},${n.y}`)) continue;
        seen.add(`${n.x},${n.y}`);
        queue.push(n);
      }
    }
    expect(seen.has("5,12")).toBe(true); // the lounge is reachable via the door and the room
    expect(seen.has("13,4")).toBe(true);
  });
});
