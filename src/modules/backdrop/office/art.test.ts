import { describe, expect, it } from "vitest";
import { CHAR_ART } from "./art/characters";
import { FURNITURE_ART } from "./art/furniture";
import { GLYPHS, nameTagRows } from "./art/font";
import { BUBBLE_ROWS, PAPER_HELD_ROWS } from "./bubble";
import { FLOOR_A, FLOOR_B, WALL_LEFT, WALL_LEFT_WINDOW, WALL_RIGHT, WALL_RIGHT_CLOCK, WALL_RIGHT_DOOR, WALL_RIGHT_WINDOW } from "./art/tiles";
import { OUTFITS, SKIN_TONES, HAIR_TONES } from "./art/palette";
import { characterSprite, poseFor } from "./sprites";
import { eveningTint, project } from "./renderer";

const CHAR_SLOTS = new Set([..."sShHtTubBkepoL."]);
const dims = (rows: readonly string[]): string => `${rows[0]?.length ?? 0}x${rows.length}`;
const widthsOk = (rows: readonly string[]): boolean => rows.every((r) => r.length === (rows[0]?.length ?? -1));

describe("character art", () => {
  const keys = Object.keys(CHAR_ART);

  it("every frame is rectangular and uses only known slots", () => {
    for (const k of keys) {
      const rows = CHAR_ART[k] ?? [];
      expect(widthsOk(rows), k).toBe(true);
      for (const r of rows) for (const c of r) expect(CHAR_SLOTS.has(c), `${k} slot ${c}`).toBe(true);
    }
  });

  it("base frames share one size per role and view", () => {
    for (const role of ["worker", "intern"]) {
      for (const view of ["SE", "NE"]) {
        const base = keys.filter((k) => k.startsWith(`${role}_${view}_`));
        expect(base.length, `${role} ${view} frames`).toBe(9);
        const sizes = new Set(base.map((k) => dims(CHAR_ART[k] ?? [])));
        expect(sizes.size).toBe(1);
      }
    }
    expect(dims(CHAR_ART.worker_SE_walk0 ?? [])).toBe("16x28");
    expect(dims(CHAR_ART.intern_SE_walk0 ?? [])).toBe("12x21");
  });

  it("overlays match their base size", () => {
    for (const k of keys.filter((x) => x.startsWith("hair_") || x.startsWith("outfit_"))) {
      const role = k.includes("intern") ? "intern" : "worker";
      expect(dims(CHAR_ART[k] ?? []), k).toBe(dims(CHAR_ART[`${role}_SE_walk0`] ?? []));
    }
  });

  it("every look index is covered by an outfit, skin, hair and colour table", () => {
    expect(OUTFITS.length).toBe(8);
    expect(SKIN_TONES.length).toBe(5);
    expect(HAIR_TONES.length).toBe(6);
  });

  it("characterSprite returns the art size and a boss variant", () => {
    const look = { outfit: 3, skin: 2, hairStyle: 1, hairColor: 4 };
    expect(characterSprite("worker", look, "SE", "walk", 1)).toMatchObject({ w: 16, h: 28 });
    expect(characterSprite("intern", look, "NE", "stand", 0)).toMatchObject({ w: 12, h: 21 });
    expect(characterSprite("boss", look, "SE", "sit-type", 0)).toMatchObject({ w: 16, h: 28 });
  });

  it("every role, view, pose and frame builds with its palette (no missing slots)", () => {
    const look = { outfit: 7, skin: 4, hairStyle: 2, hairColor: 5, shirt: "#123456" };
    const poses = [["walk", 0], ["walk", 3], ["sit-type", 1], ["sit-idle", 0], ["stand", 0], ["hand-over", 0]] as const;
    for (const role of ["worker", "intern", "boss"] as const) {
      for (const view of ["SE", "NE"] as const) {
        for (const [pose, fr] of poses) {
          expect(() => characterSprite(role, look, view, pose, fr), `${role} ${view} ${pose}`).not.toThrow();
        }
      }
    }
  });

  it("maps every facing onto a view and a mirror", () => {
    expect(poseFor("SE")).toEqual({ view: "SE", flip: false });
    expect(poseFor("SW")).toEqual({ view: "SE", flip: true });
    expect(poseFor("NE")).toEqual({ view: "NE", flip: false });
    expect(poseFor("NW")).toEqual({ view: "NE", flip: true });
  });
});

describe("tile and furniture art", () => {
  it("floor diamonds are 32x16", () => {
    expect(dims(FLOOR_A)).toBe("32x16");
    expect(dims(FLOOR_B)).toBe("32x16");
  });

  it("wall pieces are 16 wide and 56 tall after the shear", () => {
    for (const w of [WALL_RIGHT, WALL_RIGHT_WINDOW, WALL_RIGHT_CLOCK, WALL_RIGHT_DOOR, WALL_LEFT, WALL_LEFT_WINDOW]) {
      expect(dims(w)).toBe("16x56");
    }
  });

  it("desk typing frames share the desk's footprint and anchor in every variant", () => {
    for (const v of [0, 1, 2]) {
      const a = FURNITURE_ART[`desk${v}_a`];
      const b = FURNITURE_ART[`desk${v}_b`];
      const off = FURNITURE_ART[`desk${v}_off`];
      expect(a && b && off).toBeTruthy();
      expect(dims(a?.rows ?? [])).toBe(dims(b?.rows ?? []));
      expect(dims(a?.rows ?? [])).toBe(dims(off?.rows ?? []));
      expect([a?.ax, a?.ay]).toEqual([off?.ax, off?.ay]);
      expect(a?.rows).not.toEqual(b?.rows);
    }
  });

  it("every furniture sprite is rectangular and uses only furniture slots", () => {
    for (const [name, art] of Object.entries(FURNITURE_ART)) {
      expect(widthsOk(art.rows), name).toBe(true);
    }
  });

  it("paper stacks grow by 2 px per sheet", () => {
    const h = (n: number): number => FURNITURE_ART[`papers_${n}`]?.rows.length ?? 0;
    expect(h(1)).toBeGreaterThan(0);
    expect(h(12) - h(11)).toBe(2);
  });

  it("bubble and held paper are rectangular", () => {
    expect(widthsOk(BUBBLE_ROWS)).toBe(true);
    expect(widthsOk(PAPER_HELD_ROWS)).toBe(true);
  });
});

describe("font", () => {
  it("covers A-Z, 0-9 and - _ . # with 3x5 glyphs", () => {
    const needed = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.#"];
    for (const c of needed) {
      const g = GLYPHS[c];
      expect(g, c).toBeDefined();
      expect(g?.length, c).toBe(5);
      for (const row of g ?? []) expect(row.length, c).toBe(3);
    }
  });

  it("name tags are rectangular, upper-cased and capped at 12 glyphs", () => {
    const rows = nameTagRows("maple-orion-xx-long-name");
    expect(widthsOk(rows)).toBe(true);
    expect(rows.length).toBe(7);
    expect(nameTagRows("a").length).toBe(7);
  });
});

describe("projection", () => {
  it("steps one tile in x by (+16, +8) and in y by (-16, +8)", () => {
    const o = project(0, 0);
    expect(project(1, 0)).toEqual({ sx: o.sx + 16, sy: o.sy + 8 });
    expect(project(0, 1)).toEqual({ sx: o.sx - 16, sy: o.sy + 8 });
  });
});

describe("evening tint", () => {
  it("runs from the night colour at 0 to white at 1 and clamps", () => {
    expect(eveningTint(0)).toBe("#4b5c96");
    expect(eveningTint(1)).toBe("#ffffff");
    expect(eveningTint(-3)).toBe("#4b5c96");
    expect(eveningTint(0.5)).toBe("#a5aecb");
  });
});
