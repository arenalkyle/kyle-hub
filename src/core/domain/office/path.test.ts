import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT as L } from "./layout";
import { findPath, type Tile } from "./path";

const walk = (t: Tile) => !L.blocked(t.x, t.y);

describe("findPath", () => {
  it("returns the start alone when already there", () => {
    expect(findPath({ x: 4, y: 4 }, { x: 4, y: 4 }, walk)).toEqual([{ x: 4, y: 4 }]);
  });

  it("finds a shortest 4-neighbour path that never enters blocked tiles", () => {
    const from = { x: 12, y: -1 };
    const to = { x: 17, y: 11 };
    const path = findPath(from, to, walk);
    expect(path).not.toBeNull();
    expect(path?.[0]).toEqual(from);
    expect(path?.at(-1)).toEqual(to);
    expect(path?.length).toBe(Math.abs(17 - 12) + Math.abs(11 - -1) + 1);
    for (let i = 1; i < (path?.length ?? 0); i++) {
      const a = path?.[i - 1];
      const b = path?.[i];
      expect(Math.abs(a!.x - b!.x) + Math.abs(a!.y - b!.y)).toBe(1);
      if (i < (path?.length ?? 0) - 1) expect(walk(b!)).toBe(true);
    }
  });

  it("allows the goal on a seat or stool even though it is a chair tile only", () => {
    const seat = L.desks[0]!.seat;
    const path = findPath({ x: 4, y: 6 }, seat, walk);
    expect(path?.at(-1)).toEqual(seat);
  });

  it("is deterministic", () => {
    const a = findPath({ x: 12, y: 0 }, { x: 10, y: 10 }, walk);
    const b = findPath({ x: 12, y: 0 }, { x: 10, y: 10 }, walk);
    expect(a).toEqual(b);
  });

  it("returns null when the goal is walled off", () => {
    const inside = (t: Tile) => t.x >= 0 && t.y >= 0 && t.x < 11 && t.y < 11;
    const boxed = (t: Tile) => inside(t) && Math.abs(t.x - 5) + Math.abs(t.y - 5) !== 1;
    expect(findPath({ x: 0, y: 0 }, { x: 5, y: 5 }, boxed)).toBeNull();
  });
});
