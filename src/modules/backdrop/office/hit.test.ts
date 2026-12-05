import { describe, expect, it } from "vitest";
import { hitsRect, outlineSprite, pickRect, targetBounds, type HitRect, type HitTarget } from "./hit";
import { sprite } from "./pixel";

const pal = { x: "#ff0000" };
const solid = sprite(["xx", "xx"], pal);
const ring = sprite(["xxx", "x.x", "xxx"], pal); // transparent middle
const tgt = (id: string): HitTarget => ({ kind: "prop", id, label: id, type: "t" });
const rect = (id: string | undefined, s: ReturnType<typeof sprite>, x: number, y: number, flip = false): HitRect => ({ target: id ? tgt(id) : undefined, sprite: s, x, y, flip });

describe("hit resolution", () => {
  it("hits opaque pixels and misses outside the sprite rect", () => {
    const r = rect("a", solid, 10, 10);
    expect(hitsRect(r, 10.5, 10.5)).toBe(true);
    expect(hitsRect(r, 11.9, 11.9)).toBe(true);
    expect(hitsRect(r, 12, 10)).toBe(false);
    expect(hitsRect(r, 9.9, 10)).toBe(false);
  });

  it("overlap: the topmost (last drawn) sprite wins", () => {
    const list = [rect("back", solid, 0, 0), rect("front", solid, 1, 1)];
    expect(pickRect(list, 1.5, 1.5)?.target?.id).toBe("front");
    expect(pickRect(list, 0.5, 0.5)?.target?.id).toBe("back");
  });

  it("a transparent pixel falls through to the sprite behind", () => {
    const list = [rect("back", solid, 0, 0), rect("front", ring, 0, 0)];
    expect(pickRect(list, 1.5, 1.5)?.target?.id).toBe("back"); // the ring's hole
    expect(pickRect(list, 0.5, 0.5)?.target?.id).toBe("front");
  });

  it("a blocker (no target) hides what is behind it and yields no hit", () => {
    const list = [rect("back", solid, 0, 0), rect(undefined, solid, 0, 0)];
    expect(pickRect(list, 0.5, 0.5)).toBeUndefined();
  });

  it("mirrors the mask for flipped sprites", () => {
    const half = sprite(["x."], pal);
    expect(hitsRect(rect("a", half, 0, 0, false), 0.5, 0.5)).toBe(true);
    expect(hitsRect(rect("a", half, 0, 0, true), 0.5, 0.5)).toBe(false);
    expect(hitsRect(rect("a", half, 0, 0, true), 1.5, 0.5)).toBe(true);
  });

  it("targetBounds unions all sprites of a target", () => {
    const list = [rect("a", solid, 0, 0), rect("b", solid, 5, 5), rect("a", solid, 4, 2)];
    expect(targetBounds(list, "a")).toEqual({ x0: 0, y0: 0, x1: 6, y1: 4 });
    expect(targetBounds(list, "zzz")).toBeUndefined();
  });

  it("outlineSprite is a 1 px ring outside the opaque pixels only", () => {
    const o = outlineSprite(solid, 0xff00ff00);
    expect([o.w, o.h]).toEqual([4, 4]);
    const at = (x: number, y: number): number => o.px[y * o.w + x] as number;
    expect(at(1, 1)).toBe(0); // inside the sprite
    expect(at(1, 0)).not.toBe(0); // above it
    expect(at(0, 0)).toBe(0); // corners are not 4-neighbours
    expect(at(3, 1)).not.toBe(0);
  });
});
