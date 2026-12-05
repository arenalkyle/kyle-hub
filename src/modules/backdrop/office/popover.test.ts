import { describe, expect, it } from "vitest";
import { movedFar, placePopover } from "./popover";

const view = { x: 0, y: 0, w: 800, h: 600 };
const size = { w: 200, h: 80 };

describe("popover placement", () => {
  it("centres above the anchor with a gap", () => {
    const p = placePopover({ x: 400, y: 300 }, size, view);
    expect(p).toMatchObject({ left: 300, top: 210, side: "above" });
    expect(p.arrowX).toBe(100);
  });

  it("flips below when there is no room above", () => {
    const p = placePopover({ x: 400, y: 40 }, size, view);
    expect(p.side).toBe("below");
    expect(p.top).toBe(50);
  });

  it("clamps into the view on every edge, keeping the arrow on the anchor", () => {
    const left = placePopover({ x: 5, y: 300 }, size, view);
    expect(left.left).toBe(8);
    expect(left.arrowX).toBe(10); // anchor is left of the box: arrow pinned to its edge margin
    const right = placePopover({ x: 795, y: 300 }, size, view);
    expect(right.left).toBe(800 - 8 - 200);
    expect(right.arrowX).toBe(190);
    const bottom = placePopover({ x: 400, y: 900 }, size, view);
    expect(bottom.top).toBe(600 - 8 - 80);
  });

  it("copes with a popover bigger than the view", () => {
    const p = placePopover({ x: 50, y: 50 }, { w: 2000, h: 2000 }, view);
    expect([p.left, p.top]).toEqual([8, 8]);
  });

  it("respects a view that does not start at the origin", () => {
    const p = placePopover({ x: 120, y: 200 }, size, { x: 100, y: 100, w: 400, h: 400 });
    expect(p.left).toBe(108);
  });

  it("closes when the anchor was carried far from where it opened", () => {
    expect(movedFar({ x: 0, y: 0 }, { x: 100, y: 100 })).toBe(false);
    expect(movedFar({ x: 0, y: 0 }, { x: 300, y: 0 })).toBe(true);
  });
});
