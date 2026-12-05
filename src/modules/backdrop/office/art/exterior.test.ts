import { describe, expect, it } from "vitest";
import { exteriorArt, exteriorProps, groundAt, groundTile, type ExteriorKind } from "./exterior";

const W = 58, H = 40;

describe("office grounds", () => {
  it("has no ground inside the room", () => {
    expect(groundAt(0, 0, W, H)).toBeUndefined();
    expect(groundAt(W - 1, H - 1, W, H)).toBeUndefined();
  });

  it("runs a sidewalk along both open sides, a road past the right one and a lot in front of the left one", () => {
    expect(groundAt(W, 10, W, H)?.kind).toBe("walk");
    expect(groundAt(10, H + 1, W, H)?.kind).toBe("walk");
    expect(groundAt(W + 3, 10, W, H)?.kind).toBe("road");
    expect(groundAt(20, H + 3, W, H)?.kind).toBe("lot");
    expect(groundAt(-4, 10, W, H)?.kind).toBe("grass");
  });

  it("ground tiles are 32x16 diamonds with every slot in the palette", () => {
    for (const kind of ["grass", "walk", "road", "lot"] as const) {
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
