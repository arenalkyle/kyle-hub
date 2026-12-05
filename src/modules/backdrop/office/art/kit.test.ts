import { describe, expect, it } from "vitest";
import { sprite } from "../pixel";
import { DESK_ART, DESK_VARIANTS } from "./deskgen";
import { CHAIR_ART, backrestInFront, chairLayers } from "./chairgen";
import { BOSS_ART } from "./bossgen";
import { Kit, solid } from "./kit";
import { PLACEHOLDER_LOOKS, placeholderArt } from "./placeholder";
import { floorTile } from "./floorgen";
import { withBlinds } from "./walldecor";
import { FURNITURE_ART } from "./furniture";
import { FURN_PAL } from "./palette";

const GENERATED = { ...DESK_ART, ...CHAIR_ART, ...BOSS_ART };

describe("iso prop kit", () => {
  it("keeps the outline inside the silhouette: nothing solid on the sprite border, every edge pixel is the outline colour", () => {
    const k = new Kit(32, 32, 16, 24);
    k.box(-0.4, 0.4, -0.4, 0.4, 0, 10, solid("#8a6a45"));
    k.outlineInside();
    const rows = k.art().rows;
    const w = rows[0]?.length ?? 0;
    // the art is cropped to its bounds, so the outline ring is the outermost solid layer
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < w; x++) {
      const solidAt = (xx: number, yy: number): boolean => (rows[yy]?.[xx] ?? ".") !== ".";
      if (!solidAt(x, y)) continue;
      const edge = !solidAt(x + 1, y) || !solidAt(x - 1, y) || !solidAt(x, y + 1) || !solidAt(x, y - 1);
      if (edge) expect(rows[y]?.[x]).toBe("o");
    }
  });

  it("a turned object is drawn from the other side (hidden faces are skipped)", () => {
    const a = new Kit(32, 32, 16, 24);
    a.face(-0.4, 0.4, 0, 4, 10, "x");
    const b = new Kit(32, 32, 16, 24);
    b.turn = 2;
    b.face(-0.4, 0.4, 0, 4, 10, "x");
    expect(a.g.some((r) => r.includes("x"))).toBe(true);
    expect(b.g.some((r) => r.includes("x"))).toBe(false);
  });

  it("octagonal prisms render", () => {
    const k = new Kit(32, 40, 16, 30);
    k.prism(0, 0, 0.4, 0, 12, { top: "#d9822b", front: "#b86a1c", side: "#8f5214" });
    expect(k.art().rows.length).toBeGreaterThan(10);
  });
});

describe("generated furniture", () => {
  it("builds both facings of every desk variant with swappable typing frames", () => {
    for (const side of ["desk", "deskSW"]) {
      for (let v = 0; v < DESK_VARIANTS; v++) {
        const a = DESK_ART[`${side}${v}_a`], b = DESK_ART[`${side}${v}_b`], off = DESK_ART[`${side}${v}_off`];
        expect(a && b && off, `${side}${v}`).toBeTruthy();
        expect(a?.rows.length).toBe(off?.rows.length);
        expect([a?.ax, a?.ay]).toEqual([off?.ax, off?.ay]);
        expect(a?.rows).not.toEqual(b?.rows);
      }
    }
  });

  it("SW desks show the back of the monitor: no screen colours, a divider and a cable tray instead", () => {
    const ne = (DESK_ART.desk0_a?.rows ?? []).join("");
    const sw = (DESK_ART.deskSW0_a?.rows ?? []).join("");
    expect(ne).toContain("l"); // code lines on the screen
    expect(sw).not.toContain("l");
    const fabric = Object.entries(DESK_ART.deskSW0_a?.pal ?? {}).find(([, c]) => c === "#667c90")?.[0];
    expect(fabric && sw.includes(fabric)).toBe(true); // the divider fabric
  });

  it("every generated sprite is rectangular, builds with its palette and never uses a partly transparent colour", () => {
    for (const [name, art] of Object.entries({ ...GENERATED, ...FURNITURE_ART })) {
      const w = art.rows[0]?.length ?? 0;
      expect(art.rows.every((r) => r.length === w), name).toBe(true);
      const pal = art.pal ?? FURN_PAL;
      expect(() => sprite(art.rows, pal), name).not.toThrow();
      for (const hex of Object.values(pal)) expect(hex, `${name} ${hex}`).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it("chairs split into layers: backrest in front for NE/NW seats, behind for SE/SW; stools have no front", () => {
    expect(backrestInFront("NE")).toBe(true);
    expect(backrestInFront("NW")).toBe(true);
    expect(backrestInFront("SW")).toBe(false);
    expect(backrestInFront("SE")).toBe(false);
    for (const dir of ["NE", "SW"] as const) {
      const l = chairLayers("office", dir);
      expect(l.front, dir).toBeTruthy();
      expect(l.back.rows.length).toBe(l.front?.rows.length);
      expect([l.back.ax, l.back.ay]).toEqual([l.front?.ax, l.front?.ay]);
    }
    expect(chairLayers("stool", "NE").front).toBeUndefined();
    // the NE backrest is tall and in the front layer, so the front layer reaches higher than the back layer's seat
    const ne = chairLayers("office", "NE");
    const top = (rows: readonly string[]): number => rows.findIndex((r) => /[^.]/.test(r));
    expect(top(ne.front?.rows ?? [])).toBeLessThan(top(ne.back.rows) + 1);
  });

  it("the boss desk has two frames and a return", () => {
    expect(BOSS_ART.bossDesk_a?.rows.length).toBe(BOSS_ART.bossDesk_b?.rows.length);
    expect(BOSS_ART.bossReturn).toBeTruthy();
  });
});

describe("placeholders", () => {
  it("every look builds from the kit and stays inside its sprite", () => {
    for (const kind of Object.keys(PLACEHOLDER_LOOKS) as Array<keyof typeof PLACEHOLDER_LOOKS>) {
      const art = placeholderArt(kind, 2, 1, false);
      expect(art, kind).toBeTruthy();
      expect(() => sprite(art?.rows ?? [], art?.pal ?? FURN_PAL), kind).not.toThrow();
    }
    expect(placeholderArt("partition", 4, 1, false)).toBeTruthy();
    expect(placeholderArt("partition", 1, 3, false)).toBeTruthy();
    expect(placeholderArt("door", 1, 1, false)).toBeUndefined();
  });
});

describe("floor and wall art", () => {
  it("every material has 3 variants that differ, as 32x16 diamonds", () => {
    for (const m of ["wood", "carpet", "tile", "bossWood"] as const) {
      const rows = [0, 1, 2].map((v) => floorTile(m, v).rows.join("\n"));
      expect(new Set(rows).size, m).toBe(3);
      const t = floorTile(m, 0);
      expect(t.rows).toHaveLength(16);
      expect(t.rows.every((r) => r.length === 32)).toBe(true);
      expect(() => sprite(t.rows, t.pal), m).not.toThrow();
    }
  });

  it("rug tiles draw a border only on edges without a neighbour", () => {
    const inner = floorTile("rug", 0, 0).rows.join("");
    const bordered = floorTile("rug", 0, 15).rows.join("");
    expect(inner).not.toContain("e");
    expect(bordered).toContain("e");
  });

  it("blinds replace glass rows and keep the sprite size", () => {
    const rows = ["WWWW", "WgGW", "WgGW", "WgGW", "WgGW", "WWWW"];
    const out = withBlinds(rows, 0.5);
    expect(out).toHaveLength(rows.length);
    expect(out.join("")).toContain("K");
    expect(out.join("")).toContain("g");
    expect(withBlinds(rows, 0)).toEqual(rows);
  });
});
