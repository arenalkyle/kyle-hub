import { describe, expect, it } from "vitest";
import { placeTags, type TagBox } from "./tags";

const box = (id: string, x: number, y: number, prio: number, w = 20, h = 7): TagBox => ({ id, x, y, w, h, prio });

describe("placeTags", () => {
  it("leaves separate tags where they are", () => {
    const r = placeTags([box("a", 0, 0, 1), box("b", 40, 0, 2)]);
    expect(r.get("a")).toBe(0);
    expect(r.get("b")).toBe(0);
  });

  it("nudges the lower-priority tag up until it is free", () => {
    const r = placeTags([box("front", 0, 20, 5), box("back", 4, 22, 1)]);
    expect(r.get("front")).toBe(0);
    expect(r.get("back")).toBe(-16);
  });

  it("stacks three colliding tags without any overlap", () => {
    const boxes = [box("a", 0, 30, 3), box("b", 2, 31, 2), box("c", 3, 29, 1)];
    const r = placeTags(boxes);
    const rects = boxes.map((b) => ({ y: b.y + (r.get(b.id) ?? 0), id: b.id }));
    for (const p of rects) for (const q of rects) if (p.id < q.id) expect(Math.abs(p.y - q.y)).toBeGreaterThanOrEqual(7);
  });

  it("hides a tag that cannot be placed within the nudge limit", () => {
    const boxes = Array.from({ length: 6 }, (_, i) => box(`t${i}`, 0, 50, 10 - i));
    const r = placeTags(boxes);
    expect([...r.values()].filter((v) => v === null).length).toBeGreaterThan(0);
    expect(r.get("t0")).toBe(0);
  });
});
