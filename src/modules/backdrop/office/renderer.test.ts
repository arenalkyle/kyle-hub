import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT, type CharacterView, type OfficeSnapshot } from "../../../core/domain/office";
import { buildDrawList, buildPropEntries, seatDefs } from "./renderer";

const look = { outfit: 0, skin: 0, hairStyle: 0, hairColor: 0 };
const sitter = (id: string, tile: { x: number; y: number }, dir: "NE" | "SW"): CharacterView => ({
  key: id, id, role: "worker", name: id, look, x: tile.x + 0.5, y: tile.y + 0.5, dir, pose: "sit-type", frame: 0, carrying: false,
});
const snap = (chars: CharacterView[]): OfficeSnapshot => ({ boss: { pose: "type", papers: 0 }, chars, matches: [], tick: 0 });
const order = (chars: CharacterView[]): string[] => buildDrawList(buildPropEntries(), seatDefs(), snap(chars), 0).map((s) => s.id);

describe("seat draw order", () => {
  const sw = OFFICE_LAYOUT.desks.find((d) => d.facing === "SW");
  const ne = OFFICE_LAYOUT.desks.find((d) => d.facing === "NE");

  it("has desks for both facings", () => {
    expect(sw && ne).toBeTruthy();
  });

  it("SW desk: chair back layer, then the character, then the chair front layer, then the desk (it covers the legs)", () => {
    if (!sw) return;
    const o = order([sitter("w", sw.seat, "SW")]);
    const at = (id: string): number => o.indexOf(id);
    const seat = `office@${sw.seat.x},${sw.seat.y}`;
    expect(at(`${seat}:back`)).toBeGreaterThanOrEqual(0);
    expect(at(`${seat}:back`)).toBeLessThan(at("char:w"));
    expect(at("char:w")).toBeLessThan(at(`${seat}:front`));
    expect(at(`${seat}:front`)).toBeLessThan(at(`desk@${sw.desk.x},${sw.desk.y}`));
  });

  it("NE desk: the desk draws first, then the chair back, the character and the chair front (backrest on the camera side)", () => {
    if (!ne) return;
    const o = order([sitter("w", ne.seat, "NE")]);
    const at = (id: string): number => o.indexOf(id);
    const seat = `office@${ne.seat.x},${ne.seat.y}`;
    expect(at(`desk@${ne.desk.x},${ne.desk.y}`)).toBeLessThan(at(`${seat}:back`));
    expect(at(`${seat}:back`)).toBeLessThan(at("char:w"));
    expect(at("char:w")).toBeLessThan(at(`${seat}:front`));
  });

  it("an occupant is drawn only inside its seat entry", () => {
    if (!ne) return;
    const o = order([sitter("w", ne.seat, "NE")]);
    expect(o.filter((id) => id === "char:w")).toHaveLength(1);
  });

  it("the boss draws between his chair layers and the desk covers him", () => {
    const o = order([]);
    const b = OFFICE_LAYOUT.bossSeat;
    const seat = `leather@${b.x},${b.y}`;
    expect(o.indexOf(`${seat}:back`)).toBeLessThan(o.indexOf("char:boss"));
    expect(o.indexOf("char:boss")).toBeLessThan(o.indexOf("bossDesk"));
  });

  it("a sofa draws its cushions, then every sitter, then its backrest and arms", () => {
    const sofa = OFFICE_LAYOUT.loungeSeats.filter((s) => s.kind === "sofa");
    const first = sofa[0];
    if (!first) throw new Error("no sofa");
    const mates = sofa.filter((s) => s.tile.y === first.tile.y && s.tile.x >= first.tile.x && s.tile.x < first.tile.x + 3);
    const chars = mates.slice(0, 2).map((s, i) => ({ ...sitter(`s${i}`, s.tile, "NE"), pose: "sit-idle" as const }));
    const o = order(chars);
    const id = `sofa@${first.tile.x},${first.tile.y}`;
    const back = o.indexOf(`${id}:back`), front = o.indexOf(`${id}:front`);
    expect(back).toBeGreaterThanOrEqual(0);
    expect(front).toBeGreaterThan(back);
    for (const c of chars) {
      expect(o.indexOf(`char:${c.id}`)).toBeGreaterThan(back);
      expect(o.indexOf(`char:${c.id}`)).toBeLessThan(front);
    }
  });

  it("a bean bag seat wraps its occupant between back and front layers", () => {
    const bag = OFFICE_LAYOUT.loungeSeats.find((s) => s.kind === "beanBag");
    if (!bag) throw new Error("no bean bag");
    const o = order([{ ...sitter("b", bag.tile, "NE"), pose: "sit-idle" }]);
    const id = `beanBag@${bag.tile.x},${bag.tile.y}`;
    expect(o.indexOf(`${id}:back`)).toBeLessThan(o.indexOf("char:b"));
    expect(o.indexOf("char:b")).toBeLessThan(o.indexOf(`${id}:front`));
  });

  it("a walking character is a separate entry sorted by footprint", () => {
    const walker: CharacterView = { ...sitter("v", { x: 20, y: 20 }, "NE"), pose: "walk" };
    expect(order([walker])).toContain("char:v");
  });
});

describe("camera bounds", () => {
  it("never zooms out past the grounds, and still offers zooming out below the room-filling view", async () => {
    const { zoomLevels, minWorldScale } = await import("./renderer");
    for (const [w, h] of [[1676, 1001], [3840, 2160], [800, 500]] as const) {
      const lv = zoomLevels(w, h);
      expect(Math.min(...lv), `${w}x${h}`).toBeGreaterThanOrEqual(minWorldScale(w, h) - 1e-9);
    }
    expect(zoomLevels(800, 500)[0]).toBeLessThan(1);
  });

  it("keeps the view's edges inside the grounds while panning, but lets it move", async () => {
    const { clampCamera, ROOM_W, ROOM_H } = await import("./renderer");
    const vw = 1676, vh = 1001;
    const left = clampCamera({ cx: -9999, cy: ROOM_H / 2, zoom: 1 }, vw, vh);
    const right = clampCamera({ cx: 99999, cy: ROOM_H / 2, zoom: 1 }, vw, vh);
    // the edges stop at the world edge: the same margin past the room on both sides
    expect(left.cx - vw / 2 + (right.cx + vw / 2 - ROOM_W)).toBeCloseTo(0);
    expect(right.cx - left.cx).toBeGreaterThan(100); // there is room to pan
    const mid = clampCamera({ cx: ROOM_W / 2 - 100, cy: ROOM_H / 2 + 50, zoom: 1 }, vw, vh);
    expect(mid.cx).toBe(ROOM_W / 2 - 100);
    expect(mid.cy).toBe(ROOM_H / 2 + 50);
  });
});
