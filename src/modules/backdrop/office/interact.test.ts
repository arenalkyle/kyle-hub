import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT, type CharacterView, type OfficeSnapshot } from "../../../core/domain/office";
import { runClick, type ClickEffects } from "./interact";
import type { Picked } from "./renderer";
import { characterState, characterTarget, LIGHT_SWITCH } from "./renderer";
import type { PopoverSpec } from "./popover";
import { ToyState, type LightMode } from "./toys";

const bounds = { x0: 10, y0: 20, x1: 30, y1: 60 };
const prop = (type: string, id = `${type}@1,1`, extra: object = {}): Picked => ({ target: { kind: "prop", id, label: type, type, ...extra }, bounds });
const look = { outfit: 0, skin: 0, hairStyle: 0, hairColor: 0 };
const ch = (over: Partial<CharacterView>): CharacterView => ({ key: "k", id: "s1", role: "worker", name: "N", look, x: 1, y: 1, dir: "NE", pose: "sit-type", frame: 0, carrying: false, ...over });
const snap = (papers = 3): OfficeSnapshot => ({ boss: { pose: "type", papers }, chars: [], matches: [], tick: 0 });

function harness(over: Partial<ClickEffects> = {}) {
  const log = { focus: [] as string[], match: [] as number[], pop: [] as PopoverSpec[], light: [] as LightMode[], panels: [] as string[] };
  const fx: ClickEffects = {
    toys: new ToyState(), now: 5000, snap: snap(),
    focusSession: (id) => log.focus.push(id),
    startMatch: (t) => (log.match.push(t), true),
    openPopover: (s) => log.pop.push(s),
    openPanel: (id) => log.panels.push(id),
    dark: false, light: undefined,
    setLight: (m) => log.light.push(m),
    ...over,
  };
  return { fx, log };
}

describe("character targets", () => {
  it("a worker focuses its own session, an intern its parent's, a visitor nothing", () => {
    expect(characterTarget(ch({ id: "s1", key: "s1" })).ref).toBe("s1");
    expect(characterTarget(ch({ role: "intern", id: "agent9", key: "agent9", parentId: "s1" })).ref).toBe("s1");
    expect(characterTarget(ch({ visitor: true, id: "visitor:1" })).ref).toBeUndefined();
  });

  it("describes the state", () => {
    expect(characterState({ pose: "sit-type", carrying: false })).toBe("working");
    expect(characterState({ pose: "walk", carrying: true })).toBe("delivering a paper");
    expect(characterState({ pose: "sit-idle", carrying: false, bubble: "!" })).toBe("needs input");
  });
});

describe("clicks", () => {
  it("worker/intern click focuses the session via the service", () => {
    const { fx, log } = harness();
    expect(runClick({ target: characterTarget(ch({})), bounds }, fx)).toBe("focus");
    expect(runClick({ target: characterTarget(ch({ role: "intern", parentId: "p1" })), bounds }, fx)).toBe("focus");
    expect(log.focus).toEqual(["s1", "p1"]);
  });

  it("a visitor click opens a popover instead", () => {
    const { fx, log } = harness();
    runClick({ target: characterTarget(ch({ visitor: true })), bounds }, fx);
    expect(log.focus).toEqual([]);
    expect(log.pop[0]?.title).toBe("Visitor");
  });

  it("ping-pong starts a match at that table, or says it is busy", () => {
    const { fx, log } = harness();
    expect(runClick(prop("pingPong", "pingPong@3,33", { table: 1 }), fx)).toBe("match");
    expect(log.match).toEqual([1]);
    const busy = harness({ startMatch: () => false });
    expect(runClick(prop("pingPong", "pingPong@3,27", { table: 0 }), busy.fx)).toBe("busy");
    expect(busy.log.pop[0]?.lines?.[0]).toMatch(/busy/);
  });

  it("light switch moves to the other mode (theme-aware)", () => {
    const a = harness({ dark: true });
    runClick(prop("lightSwitch"), a.fx);
    expect(a.log.light).toEqual(["day"]);
    const b = harness({ dark: true, light: "day" });
    runClick(prop("lightSwitch"), b.fx);
    expect(b.log.light).toEqual(["evening"]);
  });

  it("toys: plant rustles, desk lamp and CRT toggle, vending and coffee animate with a quip", () => {
    const { fx, log } = harness();
    runClick(prop("plant", "plant@2,2"), fx);
    expect(fx.toys.progress("plant@2,2", 5100, 700)).toBeGreaterThan(0);
    runClick(prop("desk", "desk@5,5"), fx);
    expect(fx.toys.lampOn("desk@5,5")).toBe(true);
    runClick(prop("crt", "crt@7,7"), fx);
    expect(fx.toys.crtStatic("crt@7,7")).toBe(false);
    runClick(prop("vending", "vending@49,0"), fx);
    runClick(prop("coffeeMachine", "coffeeMachine@47,0"), fx);
    expect(fx.toys.progress("vending@49,0", 5100, 900)).toBeDefined();
    expect(log.pop.map((p) => p.title)).toEqual(["vending", "coffeeMachine"]);
    expect(log.pop.every((p) => (p.lines?.[0] ?? "").length > 0)).toBe(true);
  });

  it("arcade popover shows sessions closed today as the score", () => {
    const { fx, log } = harness({ snap: snap(7) });
    runClick(prop("arcade"), fx);
    expect(log.pop[0]?.lines?.[0]).toBe("7 sessions closed today");
  });

  it("popovers anchor at the top centre of the object", () => {
    const { fx, log } = harness();
    runClick(prop("arcade"), fx);
    expect(log.pop[0]?.anchor).toEqual({ sx: 20, sy: 20 });
  });

  it("live-data props open their panels", () => {
    const { fx, log } = harness();
    for (const t of ["server", "whiteboard", "bookshelf", "tv", "corkBoard", "reception", "bossDesk"]) runClick(prop(t), fx);
    expect(log.panels).toEqual(["system", "brain", "brain", "spend", "queue", "door", "boss"]);
  });

  it("the boss character opens the boss panel", () => {
    const { fx, log } = harness();
    expect(runClick({ target: { kind: "character", id: "boss", label: "Boss", type: "boss" }, bounds }, fx)).toBe("boss");
    expect(log.panels).toEqual(["boss"]);
  });

  it("arcade uses the real sessions-closed count when known", () => {
    const { fx, log } = harness({ snap: snap(7), closedToday: 1 });
    runClick(prop("arcade"), fx);
    expect(log.pop[0]?.lines?.[0]).toBe("1 session closed today");
  });

  it("scenery without a behaviour does nothing", () => {
    const { fx, log } = harness();
    expect(runClick(prop("fridge"), fx)).toBe("none");
    expect(log.pop).toEqual([]);
  });
});

describe("light switch placement", () => {
  it("sits on a free back-wall tile near the door", () => {
    expect(LIGHT_SWITCH.y).toBe(0);
    expect(Math.abs(LIGHT_SWITCH.x - OFFICE_LAYOUT.door.x)).toBeLessThanOrEqual(3);
    const taken = OFFICE_LAYOUT.placements.some((p) => p.kind !== "rug" && LIGHT_SWITCH.x >= p.x && LIGHT_SWITCH.x < p.x + p.w && LIGHT_SWITCH.y >= p.y && LIGHT_SWITCH.y < p.y + p.h);
    expect(taken).toBe(false);
  });
});
