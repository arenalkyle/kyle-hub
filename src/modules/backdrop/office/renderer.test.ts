import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT, type CharacterView, type OfficeSnapshot } from "../../../core/domain/office";
import { buildDrawList, buildPropEntries, seatDefs } from "./renderer";

const look = { outfit: 0, skin: 0, hairStyle: 0, hairColor: 0 };
const sitter = (id: string, tile: { x: number; y: number }, dir: "NE" | "SW"): CharacterView => ({
  key: id, id, role: "worker", name: id, look, x: tile.x + 0.5, y: tile.y + 0.5, dir, pose: "sit-type", frame: 0, carrying: false,
});
const snap = (chars: CharacterView[]): OfficeSnapshot => ({ boss: { pose: "type", papers: 0 }, chars, tick: 0 });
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

  it("a walking character is a separate entry sorted by footprint", () => {
    const walker: CharacterView = { ...sitter("v", { x: 20, y: 20 }, "NE"), pose: "walk" };
    expect(order([walker])).toContain("char:v");
  });
});
