import { describe, expect, it } from "vitest";
import { depthSort, drawList, footprint, pointFootprint, type DepthEntry } from "./depth";

const item = (id: string, fp = footprint(0, 0), pri = 0): { id: string; fp: ReturnType<typeof footprint>; pri: number } => ({ id, fp, pri });

describe("depthSort", () => {
  it("draws a long desk before a 1x1 prop in front of its near end (the old centre key got this wrong)", () => {
    const desk = item("desk", footprint(0, 5, 4, 1));
    const prop = item("prop", footprint(0, 6, 1, 1));
    const key = (f: ReturnType<typeof footprint>): number => f.minX + f.maxX + f.minY + f.maxY;
    expect(key(prop.fp)).toBeLessThan(key(desk.fp)); // old key: prop first, so the desk painted over it
    expect(depthSort([desk, prop]).map((i) => i.id)).toEqual(["desk", "prop"]);
    expect(depthSort([prop, desk]).map((i) => i.id)).toEqual(["desk", "prop"]);
  });

  it("draws the far side of a long object before a prop behind it", () => {
    const long = item("long", footprint(0, 5, 4, 1));
    const behindIt = item("behind", footprint(3, 4, 1, 1));
    expect(depthSort([long, behindIt]).map((i) => i.id)).toEqual(["behind", "long"]);
  });

  it("falls back to the centre key and pri for overlapping footprints", () => {
    const a = item("prop", footprint(2, 2), 0);
    const b = item("char", pointFootprint(2.5, 2.5), 1);
    expect(depthSort([b, a]).map((i) => i.id)).toEqual(["prop", "char"]);
  });

  it("terminates on cycles", () => {
    const xs = [item("a", footprint(0, 0, 3, 1)), item("b", footprint(2, -1, 1, 3)), item("c", footprint(1, 1, 3, 1))];
    expect(depthSort(xs)).toHaveLength(3);
  });
});

describe("drawList", () => {
  it("flattens the steps of sorted entries", () => {
    const e = (fp: ReturnType<typeof footprint>, steps: string[]): DepthEntry<null, null> => ({
      fp, pri: 0, sx: 0, sy: 0, steps: steps.map((s) => ({ id: s, draw: () => undefined })),
    });
    const out = drawList([e(footprint(0, 3), ["b1", "b2"]), e(footprint(0, 0), ["a1"])]);
    expect(out.map((s) => s.id)).toEqual(["a1", "b1", "b2"]);
  });
});
