import { describe, expect, it } from "vitest";
import { exteriorArt, exteriorProps, groundAt, groundTile, type ExteriorKind } from "./exterior";

const W = 58, H = 40;

describe("office grounds", () => {
  it("has no ground inside the room", () => {
    expect(groundAt(0, 0, W, H)).toBeUndefined();
    expect(groundAt(W - 1, H - 1, W, H)).toBeUndefined();
  });

  it("leaves a lawn strip against the building, then a sidewalk, and on the right a road beyond the sidewalk", () => {
    expect(groundAt(W, 10, W, H)?.kind).toBe("grass");
    expect(groundAt(W + 2, 10, W, H)?.kind).toBe("walk");
    expect(groundAt(10, H + 1, W, H)?.kind).toBe("grass");
    expect(groundAt(10, H + 3, W, H)?.kind).toBe("walk");
    expect(groundAt(W + 5, 10, W, H)?.kind).toBe("road");
    expect(groundAt(W + 2, H + 6, W, H)?.kind).toBe("walk"); // the sidewalk turns the corner
    expect(groundAt(-4, 10, W, H)?.kind).toBe("grass");
  });

  it("keeps cars few, on the road, one lane each and never straddling the centre line", () => {
    const cars = exteriorProps(W, H).filter((p) => p.kind === "car");
    expect(cars.length).toBeLessThanOrEqual(6);
    for (const c of cars) {
      const centre = c.x + c.w / 2;
      for (const t of [Math.floor(c.x + 0.01), Math.floor(c.x + c.w - 0.01)]) expect(groundAt(t, c.y, W, H)?.kind, `car@${c.x},${c.y}`).toBe("road");
      // lanes are road tiles 4-5 and 6-7 past the building; the centre line is the edge at 6
      expect([W + 5, W + 7], `car@${c.x},${c.y}`).toContain(centre);
    }
  });

  it("ground tiles are 32x16 diamonds with every slot in the palette", () => {
    for (const kind of ["grass", "walk", "road"] as const) {
      const t = groundTile(kind, 3, 5, kind === "road" ? "dash" : undefined);
      expect(t.rows).toHaveLength(16);
      for (const r of t.rows) {
        expect(r).toHaveLength(32);
        for (const c of r) if (c !== ".") expect(t.pal[c], `${kind} ${c}`).toBeDefined();
      }
    }
  });

  it("puts every prop outside the room, behind the back walls or on the open sides", () => {
    const props = exteriorProps(W, H);
    expect(props.length).toBeGreaterThan(40);
    for (const p of props) {
      const inside = p.x + p.w > 0 && p.y + p.h > 0 && p.x < W && p.y < H;
      expect(inside, `${p.kind}@${p.x},${p.y}`).toBe(false);
    }
    for (const p of props.filter((q) => q.kind === "tree" || q.kind === "pine" || q.kind === "bush")) {
      expect(groundAt(Math.floor(p.x), Math.floor(p.y), W, H)?.kind, `${p.kind}@${p.x},${p.y} on grass`).toBe("grass");
    }
    const kinds = new Set(props.map((p) => p.kind));
    for (const k of ["tree", "pine", "bush", "lamp", "bench", "car"] as ExteriorKind[]) expect(kinds.has(k), k).toBe(true);
  });

  it("every prop kind has rectangular kit art", () => {
    for (const k of ["tree", "pine", "bush", "lamp", "bench", "car"] as ExteriorKind[]) {
      const a = exteriorArt(k, 1);
      const w = a.rows[0]?.length ?? 0;
      expect(w, k).toBeGreaterThan(4);
      expect(a.rows.every((r) => r.length === w), k).toBe(true);
    }
  });
});
