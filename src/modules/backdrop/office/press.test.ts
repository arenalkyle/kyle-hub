import { describe, expect, it } from "vitest";
import { CLICK_SLOP, startPress } from "./press";

describe("click vs drag", () => {
  it("a press that stays under 5 px is a click", () => {
    const p = startPress(100, 100);
    expect(p.move(103, 103)).toBe(false); // ~4.24 px
    expect(p.dragging).toBe(false);
  });

  it("moving 5 px or more turns it into a drag, once", () => {
    const p = startPress(0, 0);
    expect(CLICK_SLOP).toBe(5);
    expect(p.move(5, 0)).toBe(true);
    expect(p.dragging).toBe(true);
    expect(p.move(6, 0)).toBe(false);
  });

  it("stays a drag when the pointer returns to the start", () => {
    const p = startPress(0, 0);
    p.move(20, 0);
    p.move(0, 0);
    expect(p.dragging).toBe(true);
    expect(p.offset(7, -3)).toEqual({ dx: 7, dy: -3 });
  });
});
