import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT, buildLayout, place } from "./layout";
import { OfficeSim, type CharacterView, type OfficeOptions } from "./sim";

/** Drives the sim with 100 ms ticks on a fake clock. */
function harness(opts?: OfficeOptions) {
  const sim = new OfficeSim(opts);
  let now = 0;
  sim.tick(now);
  const h = {
    sim,
    get now() {
      return now;
    },
    tick(secs: number) {
      for (let i = 0; i < Math.round(secs * 10); i++) {
        now += 100;
        sim.tick(now);
      }
    },
    tickTo(ms: number) {
      while (now < ms) {
        now += 100;
        sim.tick(now);
      }
    },
    /** Ticks until `pred` holds (checked after each tick). */
    until(pred: () => boolean, maxSecs = 60): boolean {
      for (let i = 0; i < maxSecs * 10; i++) {
        if (pred()) return true;
        now += 100;
        sim.tick(now);
      }
      return pred();
    },
  };
  return h;
}

const byId = (sim: OfficeSim, id: string): CharacterView[] =>
  sim.snapshot().chars.filter((c) => c.id === id);
const one = (sim: OfficeSim, id: string): CharacterView => {
  const c = byId(sim, id)[0];
  if (!c) throw new Error(`no character ${id}`);
  return c;
};
const at = (c: CharacterView | undefined, x: number, y: number): boolean =>
  c !== undefined && c.x === x && c.y === y;
const seatCentre = (i: number): [number, number] => {
  const s = OFFICE_LAYOUT.desks[i]?.seat ?? { x: 0, y: 0 };
  return [s.x + 0.5, s.y + 0.5];
};
const FIRST = seatCentre(0);
const STOOL0 = { x: (OFFICE_LAYOUT.desks[0]?.stool.x ?? 0) + 0.5, y: (OFFICE_LAYOUT.desks[0]?.stool.y ?? 0) + 0.5 };
const poiCentre = (kind: string, from = OFFICE_LAYOUT.desks[0]?.seat ?? { x: 0, y: 0 }): [number, number] => {
  const t = OFFICE_LAYOUT.pois
    .filter((p) => p.kind === kind)
    .sort((a, b) => Math.abs(a.tile.x - from.x) + Math.abs(a.tile.y - from.y) - Math.abs(b.tile.x - from.x) - Math.abs(b.tile.y - from.y))[0];
  return [(t?.tile.x ?? 0) + 0.5, (t?.tile.y ?? 0) + 0.5];
};

/** A 20x14 room: 2 desks (one SW, one NE), 2 standing desks, a filing cabinet near the first desk. */
const SMALL = buildLayout({
  floor: Array.from({ length: 14 }, () => ".".repeat(20)),
  placements: [
    place("bossDesk", 3, 1, 1, 3),
    place("bossSeat", 2, 2, 1, 1, "SE"),
    place("drop", 4, 2, 1, 1, "NW"),
    place("door", 10, 0),
    place("filing", 8, 0, 2, 1),
    place("desk", 8, 6, 2, 1, "SW"),
    place("desk", 8, 7, 2, 1, "NE"),
    place("standingDesk", 14, 6),
    place("standingDesk", 14, 8),
  ],
  zones: [],
  sealed: [{ x: 0, y: 0, w: 3, h: 5 }],
  door: { x: 10, y: 0 },
  drop: { x: 4, y: 2 },
  overflow: { x: 12, y: 11, w: 4, h: 2 },
});
const SMALL_FIRST: [number, number] = [8.5, 5.5];

describe("OfficeSim seating", () => {
  it("seeds a worker straight into the first desk", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    const c = one(h.sim, "a");
    expect([c.x, c.y, c.dir, c.pose]).toEqual([FIRST[0], FIRST[1], "SW", "sit-idle"]);
  });

  it("walks in, tours one or two stops, then sits at a desk", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A" });
    h.tick(0.1);
    expect(one(h.sim, "a").pose).toBe("walk");
    let toured = false;
    const ok = h.until(() => {
      const c = one(h.sim, "a");
      if (c.y <= 2 && c.x >= 20) toured = true;
      return at(c, ...FIRST) && c.pose === "sit-idle";
    }, 90);
    expect(ok).toBe(true);
    expect(toured).toBe(true);
  });

  it("fills desks (SW and NE), then standing slots, then floor overflow", () => {
    const h = harness({ layout: SMALL });
    h.sim.contextStarted({ id: "w0", name: "w", seeded: true });
    h.sim.contextStarted({ id: "w1", name: "w", seeded: true });
    h.tick(0.1);
    expect(one(h.sim, "w0")).toMatchObject({ x: 8.5, y: 5.5, dir: "SW" });
    expect(one(h.sim, "w1")).toMatchObject({ x: 8.5, y: 8.5, dir: "NE" });
    h.sim.contextStarted({ id: "s0", name: "s", seeded: true });
    h.tick(0.1);
    expect(at(one(h.sim, "s0"), 15.5, 6.5)).toBe(true);
    expect(one(h.sim, "s0").pose).toBe("stand");
    h.sim.contextStarted({ id: "s1", name: "s", seeded: true });
    h.sim.contextStarted({ id: "o1", name: "o", seeded: true });
    h.tick(0.1);
    const o = one(h.sim, "o1");
    expect(SMALL.overflow.some((t) => t.x + 0.5 === o.x && t.y + 0.5 === o.y)).toBe(true);
    expect(o.pose).toBe("stand");
  });

  it("seats 24 workers and 24 interns in the shipped office", () => {
    const h = harness();
    for (let i = 0; i < 24; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    for (let i = 0; i < 24; i++) h.sim.subagentStarted({ id: `s${i}`, parentId: `w${i}`, name: "s" });
    h.tick(60);
    const chars = h.sim.snapshot().chars;
    expect(chars.length).toBe(48);
    expect(new Set(chars.map((c) => `${c.x},${c.y}`)).size).toBe(48);
    expect(chars.every((c) => c.pose.startsWith("sit"))).toBe(true);
  });
});

describe("OfficeSim poses and bubbles", () => {
  it("maps activity to poses and shows ! when input is needed", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.setActivity({ id: "a", activity: "working" });
    h.tick(0.1);
    expect(one(h.sim, "a").pose).toBe("sit-type");
    h.sim.setActivity({ id: "a", activity: "needs-input" });
    h.tick(0.1);
    expect(one(h.sim, "a")).toMatchObject({ pose: "sit-idle", bubble: "!" });
    h.sim.setActivity({ id: "a", activity: "idle" });
    h.tick(0.1);
    expect(one(h.sim, "a")).toMatchObject({ pose: "sit-idle", bubble: undefined });
  });

  it("uses the stand pose at standing slots", () => {
    const h = harness({ layout: SMALL });
    for (let i = 0; i < 3; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    h.tick(0.1);
    expect(one(h.sim, "w2").pose).toBe("stand");
    h.sim.setActivity({ id: "w2", activity: "working" });
    h.tick(0.1);
    expect(one(h.sim, "w2").pose).toBe("sit-type");
  });
});

describe("OfficeSim trips and wandering", () => {
  it("read sends a seated worker to the nearest bookshelf, pauses, and returns", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "read" });
    expect(h.until(() => at(one(h.sim, "a"), ...poiCentre("bookshelf")) && one(h.sim, "a").pose === "stand", 10)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), ...FIRST) && one(h.sim, "a").pose === "sit-idle", 20)).toBe(true);
  });

  it("search sends a seated worker to the nearest filing cabinet", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "search" });
    expect(h.until(() => at(one(h.sim, "a"), ...poiCentre("filing")) && one(h.sim, "a").pose === "stand", 10)).toBe(true);
  });

  it("ignores writes and access within 8 s of the last trip", () => {
    const h = harness({ layout: SMALL });
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "write" });
    h.tick(1);
    expect(at(one(h.sim, "a"), ...SMALL_FIRST)).toBe(true);
    h.sim.access({ id: "a", kind: "search" });
    const t0 = h.now;
    h.until(() => one(h.sim, "a").pose === "stand", 10);
    h.until(() => one(h.sim, "a").pose === "sit-idle", 20);
    expect(h.now - t0).toBeLessThan(8000);
    h.sim.access({ id: "a", kind: "search" });
    h.tick(0.5);
    expect(at(one(h.sim, "a"), ...SMALL_FIRST)).toBe(true);
    h.tickTo(t0 + 8500);
    h.sim.access({ id: "a", kind: "search" });
    h.tick(0.3);
    expect(one(h.sim, "a").pose).toBe("walk");
  });

  it("wanders to the cooler or a plant after 60-120 s idle, but not when working", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.setActivity({ id: "a", activity: "working" });
    let away = false;
    for (let i = 0; i < 1300; i++) {
      h.tick(0.1);
      if (!at(one(h.sim, "a"), ...FIRST)) away = true;
    }
    expect(away).toBe(false);

    const idle = harness();
    idle.sim.contextStarted({ id: "b", name: "B", seeded: true });
    let left = false;
    for (let t = 0; t < 1300; t++) {
      idle.tick(0.1);
      if (!at(one(idle.sim, "b"), ...FIRST)) left = true;
    }
    expect(left).toBe(true);
  });
});

describe("OfficeSim boss office", () => {
  it("never steps behind the boss desk while wandering or delivering", () => {
    const { bossDesk: b } = OFFICE_LAYOUT;
    const behind = (c: CharacterView): boolean => c.x < b.x && c.y >= b.y && c.y < b.y + b.h;
    const h = harness();
    for (let i = 0; i < 6; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    let bad = 0;
    for (let t = 0; t < 4000; t++) {
      h.tick(0.1);
      if (t === 300 || t === 1500) h.sim.contextEnded({ id: `w${t === 300 ? 0 : 1}` });
      for (const c of h.sim.snapshot().chars) if (behind(c)) bad++;
    }
    expect(bad).toBe(0);
    expect(h.sim.snapshot().boss.papers).toBeGreaterThan(0);
  });
});

describe("OfficeSim context end", () => {
  it("detaches, delivers the paper to the drop point, counts it, and leaves", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.contextEnded({ id: "a" });
    h.tick(0.1);
    expect(one(h.sim, "a").carrying).toBe(true);
    expect(one(h.sim, "a").key).toBe("a#1");
    expect(h.until(() => one(h.sim, "a").pose === "hand-over", 10)).toBe(true);
    expect(at(one(h.sim, "a"), OFFICE_LAYOUT.drop.x + 0.5, OFFICE_LAYOUT.drop.y + 0.5)).toBe(true);
    expect(one(h.sim, "a").dir).toBe("NW");
    expect(h.sim.snapshot().boss.pose).toBe("receive");
    expect(h.until(() => h.sim.snapshot().boss.papers === 1, 3)).toBe(true);
    expect(h.until(() => h.sim.snapshot().chars.length === 0, 30)).toBe(true);
    expect(h.sim.snapshot().boss).toEqual({ pose: "type", papers: 1 });
  });

  it("is idempotent and ignores unknown ids", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.contextEnded({ id: "a" });
    h.sim.contextEnded({ id: "a" });
    h.sim.contextEnded({ id: "nope" });
    h.tick(30);
    expect(h.sim.snapshot().boss.papers).toBe(1);
  });

  it("a context ending during arrival goes straight to delivering", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A" });
    h.tick(1);
    h.sim.contextEnded({ id: "a" });
    expect(h.until(() => h.sim.snapshot().boss.papers === 1, 30)).toBe(true);
  });

  it("a restarted id gets a new character while the old one leaves", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.contextEnded({ id: "a" });
    h.sim.contextStarted({ id: "a", name: "A" });
    h.tick(0.1);
    const same = byId(h.sim, "a");
    expect(same.map((c) => c.key).sort()).toEqual(["a", "a#1"]);
    expect(same.find((c) => c.key === "a")?.pose).toBe("walk");
    expect(h.until(() => h.sim.snapshot().chars.every((c) => c.key === "a"), 30)).toBe(true);
    expect(h.sim.snapshot().chars.length).toBe(1);
  });

  it("resets the daily paper count when the day key changes", () => {
    let day = "d1";
    const h = harness({ dayKey: () => day });
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.contextEnded({ id: "a" });
    expect(h.until(() => h.sim.snapshot().boss.papers === 1, 30)).toBe(true);
    day = "d2";
    h.tick(0.1);
    expect(h.sim.snapshot().boss.papers).toBe(0);
  });
});

describe("OfficeSim interns", () => {
  it("exposes the parent session id in the snapshot (a click focuses the parent's tile)", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.subagentStarted({ id: "s1", parentId: "a", name: "S" });
    h.tick(0.1);
    expect(one(h.sim, "s1").parentId).toBe("a");
    expect(one(h.sim, "a").parentId).toBeUndefined();
  });

  it("sits on the parent's stool and hands over without counting", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.subagentStarted({ id: "s1", parentId: "a", name: "S" });
    expect(h.until(() => at(one(h.sim, "s1"), STOOL0.x, STOOL0.y) && one(h.sim, "s1").pose.startsWith("sit"), 40)).toBe(true);
    h.sim.subagentEnded({ id: "s1" });
    h.tick(0.1);
    expect(one(h.sim, "s1")).toMatchObject({ pose: "hand-over", dir: "NW" });
    expect(h.until(() => byId(h.sim, "s1").length === 0, 20)).toBe(true);
    expect(h.sim.snapshot().boss.papers).toBe(0);
  });

  it("keeps working on its stool when the parent leaves, then delivers for a missing parent", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.subagentStarted({ id: "s1", parentId: "a" });
    h.until(() => one(h.sim, "s1").pose.startsWith("sit"), 40);
    h.sim.contextEnded({ id: "a" });
    h.tick(5);
    expect(at(one(h.sim, "s1"), STOOL0.x, STOOL0.y)).toBe(true);
    expect(one(h.sim, "s1").pose).toBe("sit-type");
    expect(h.until(() => h.sim.snapshot().boss.papers === 1, 30)).toBe(true);
    h.sim.subagentEnded({ id: "s1" });
    expect(h.until(() => h.sim.snapshot().boss.papers === 2, 30)).toBe(true);
    expect(h.until(() => h.sim.snapshot().chars.length === 0, 30)).toBe(true);
  });

  it("caps interns at 24", () => {
    const h = harness();
    for (let i = 0; i < 25; i++) h.sim.subagentStarted({ id: `s${i}`, parentId: "none" });
    h.tick(0.1);
    expect(h.sim.snapshot().chars.filter((c) => c.role === "intern").length).toBe(24);
  });
});

describe("OfficeSim caps and determinism", () => {
  it("caps workers at 24", () => {
    const h = harness();
    for (let i = 0; i < 25; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    h.tick(0.1);
    expect(h.sim.snapshot().chars.filter((c) => c.role === "worker").length).toBe(24);
  });

  it("is deterministic for the same inputs", () => {
    const run = () => {
      const h = harness();
      h.sim.contextStarted({ id: "a", name: "A" });
      h.sim.contextStarted({ id: "b", name: "B" });
      h.sim.subagentStarted({ id: "s", parentId: "a" });
      h.tick(40);
      return h.sim.snapshot();
    };
    expect(run()).toEqual(run());
  });
});

/** SMALL plus a 3-seat sofa, a bean bag and a coffee machine (the only wander target). */
const LOUNGE = buildLayout({
  floor: Array.from({ length: 14 }, () => ".".repeat(20)),
  placements: [
    place("bossDesk", 3, 1, 1, 3),
    place("bossSeat", 2, 2, 1, 1, "SE"),
    place("drop", 4, 2, 1, 1, "NW"),
    place("door", 10, 0),
    place("desk", 8, 6, 2, 1, "SW"),
    place("desk", 8, 7, 2, 1, "NE"),
    place("sofa", 14, 10, 3, 1, "NE"),
    place("beanBag", 18, 10, 1, 1, "NE"),
    place("coffeeMachine", 14, 0),
  ],
  zones: [],
  sealed: [{ x: 0, y: 0, w: 3, h: 5 }],
  door: { x: 10, y: 0 },
  drop: { x: 4, y: 2 },
  overflow: { x: 12, y: 12, w: 2, h: 1 },
});
const SEATS = LOUNGE.loungeSeats.map((s) => `${s.tile.x + 0.5},${s.tile.y + 0.5}`);
const onSeat = (c: CharacterView): boolean => SEATS.includes(`${c.x},${c.y}`);
const seeded = (h: ReturnType<typeof harness>, id: string): void => h.sim.contextStarted({ id, name: id, seeded: true });

const deskAt = (i: number): [number, number] => [(LOUNGE.desks[i]?.seat.x ?? 0) + 0.5, (LOUNGE.desks[i]?.seat.y ?? 0) + 0.5];
const D0 = deskAt(0);
const D1 = deskAt(1);

describe("OfficeSim lounge", () => {
  it("walks an idle worker to a lounge seat after ~30 s and sits it facing the TV", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.tick(25);
    expect(at(one(h.sim, "a"), D0[0], D0[1])).toBe(true);
    expect(h.until(() => onSeat(one(h.sim, "a")) && one(h.sim, "a").pose === "sit-idle", 40)).toBe(true);
    expect(one(h.sim, "a").dir).toBe("NE");
  });

  it("gets up on working and walks back to the desk and types", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.until(() => onSeat(one(h.sim, "a")), 60);
    h.sim.setActivity({ id: "a", activity: "working" });
    expect(h.until(() => at(one(h.sim, "a"), D0[0], D0[1]), 30)).toBe(true);
    h.tick(1);
    expect(one(h.sim, "a").pose).toBe("sit-type");
  });

  it("keeps the bubble on a lounger who needs input and returns", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.until(() => onSeat(one(h.sim, "a")), 60);
    h.sim.setActivity({ id: "a", activity: "needs-input" });
    h.tick(0.5);
    expect(one(h.sim, "a").bubble).toBe("!");
    expect(h.until(() => at(one(h.sim, "a"), D0[0], D0[1]), 30)).toBe(true);
    expect(one(h.sim, "a").bubble).toBe("!");
  });

  it("keeps the desk reserved while lounging", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.until(() => onSeat(one(h.sim, "a")), 60);
    seeded(h, "b");
    expect(at(one(h.sim, "b"), D1[0], D1[1])).toBe(true); // second desk, not the first
    h.sim.contextStarted({ id: "c", name: "c", seeded: true });
    expect(at(one(h.sim, "c"), D0[0], D0[1])).toBe(false);
  });

  it("limits lounge occupants to the seats; the rest stay at their desks", () => {
    const h = harness({ layout: LOUNGE });
    for (let i = 0; i < 8; i++) seeded(h, `w${i}`);
    h.tick(120);
    const chars = h.sim.snapshot().chars;
    const seats = LOUNGE.loungeSeats.length;
    const lounging = chars.filter(onSeat);
    expect(lounging.length).toBeLessThanOrEqual(seats);
    expect(new Set(lounging.map((c) => `${c.x},${c.y}`)).size).toBe(lounging.length);
    expect(lounging.length).toBeGreaterThan(0);
  });

  it("does not send interns or working workers to the lounge", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.sim.setActivity({ id: "a", activity: "working" });
    h.sim.subagentStarted({ id: "i", parentId: "a" });
    h.tick(90);
    expect(h.sim.snapshot().chars.some(onSeat)).toBe(false);
  });

  it("is deterministic", () => {
    const run = () => {
      const h = harness({ layout: LOUNGE });
      seeded(h, "a");
      seeded(h, "b");
      h.tick(150);
      return h.sim.snapshot();
    };
    expect(run()).toEqual(run());
  });

  it("makes drink trips to the coffee machine from the lounge and sits back down", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.until(() => onSeat(one(h.sim, "a")), 60);
    const seat = { x: one(h.sim, "a").x, y: one(h.sim, "a").y };
    const coffee = LOUNGE.pois.find((p) => p.kind === "coffee");
    expect(h.until(() => one(h.sim, "a").pose === "drink", 150)).toBe(true);
    expect(at(one(h.sim, "a"), (coffee?.tile.x ?? 0) + 0.5, (coffee?.tile.y ?? 0) + 0.5)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), seat.x, seat.y) && one(h.sim, "a").pose === "sit-idle", 40)).toBe(true);
  });

  it("makes drink trips from the desk when no lounge seat is free", () => {
    const noSeats = buildLayout({
      floor: Array.from({ length: 14 }, () => ".".repeat(20)),
      placements: [
        place("bossDesk", 3, 1, 1, 3),
        place("bossSeat", 2, 2, 1, 1, "SE"),
        place("drop", 4, 2, 1, 1, "NW"),
        place("door", 10, 0),
        place("desk", 8, 6, 2, 1, "SW"),
        place("coffeeMachine", 14, 0),
      ],
      zones: [],
      sealed: [{ x: 0, y: 0, w: 3, h: 5 }],
      door: { x: 10, y: 0 },
      drop: { x: 4, y: 2 },
      overflow: { x: 12, y: 12, w: 2, h: 1 },
    });
    const h = harness({ layout: noSeats });
    seeded(h, "a");
    expect(h.until(() => one(h.sim, "a").pose === "drink", 150)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), D0[0], D0[1]) && one(h.sim, "a").pose === "sit-idle", 40)).toBe(true);
  });

  it("walks the paper to the boss when a lounging worker's context ends", () => {
    const h = harness({ layout: LOUNGE });
    seeded(h, "a");
    h.until(() => onSeat(one(h.sim, "a")), 60);
    h.sim.contextEnded({ id: "a" });
    const c = h.sim.snapshot().chars[0];
    expect(c?.carrying).toBe(true);
    expect(h.until(() => h.sim.snapshot().boss.papers === 1, 60)).toBe(true);
    expect(h.until(() => h.sim.snapshot().chars.length === 0, 60)).toBe(true);
    // the freed seat can be taken again
    seeded(h, "b");
    expect(h.until(() => onSeat(one(h.sim, "b")), 60)).toBe(true);
  });
});

/** Two ping-pong tables, a few desks and a sofa, so matches and lounging can both happen. */
const GAMES = buildLayout({
  floor: Array.from({ length: 20 }, () => ".".repeat(30)),
  placements: [
    place("bossDesk", 3, 1, 1, 3),
    place("bossSeat", 2, 2, 1, 1, "SE"),
    place("drop", 4, 2, 1, 1, "NW"),
    place("door", 10, 0),
    place("desk", 8, 6, 2, 1, "SW"),
    place("desk", 8, 7, 2, 1, "NE"),
    place("desk", 12, 6, 2, 1, "SW"),
    place("desk", 12, 7, 2, 1, "NE"),
    place("sofa", 2, 15, 3, 1, "NE"),
    place("pingPong", 20, 8, 3, 2),
    place("pingPong", 20, 13, 3, 2),
  ],
  zones: [],
  sealed: [{ x: 0, y: 0, w: 3, h: 5 }],
  door: { x: 10, y: 0 },
  drop: { x: 4, y: 2 },
  overflow: { x: 16, y: 17, w: 4, h: 1 },
});
const T0 = GAMES.pingPong[0];
const tileCentre = (t: { x: number; y: number } | undefined): [number, number] => [(t?.x ?? 0) + 0.5, (t?.y ?? 0) + 0.5];
const gseeded = (h: ReturnType<typeof harness>, id: string, act?: "working"): void => {
  h.sim.contextStarted({ id, name: id, seeded: true });
  if (act) h.sim.setActivity({ id, activity: act });
};
const matches = (h: ReturnType<typeof harness>) => h.sim.snapshot().matches;

describe("OfficeSim ping-pong", () => {
  it("starts a match 3-6 min in with two idle workers and ends it after 20-40 s", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    h.tick(170);
    expect(matches(h)).toHaveLength(0);
    expect(h.until(() => matches(h).length === 1, 240)).toBe(true);
    const m = matches(h)[0];
    expect(h.now).toBeGreaterThanOrEqual(180_000);
    expect(h.now).toBeLessThanOrEqual(360_000 + 60_000);
    expect(m?.players.slice().sort()).toEqual(["a", "b"]);
    const dur = (m?.endsAt ?? 0) - (m?.startedAt ?? 0);
    expect(dur).toBeGreaterThanOrEqual(20_000);
    expect(dur).toBeLessThanOrEqual(40_000);
    expect(h.until(() => matches(h).length === 0, 45)).toBe(true);
  });

  it("walks the players to the table ends facing the table, in the play pose", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    h.sim.startMatch(0);
    expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
    const ends = T0?.players.map((p) => tileCentre(p.tile)) ?? [];
    const cs = [one(h.sim, "a"), one(h.sim, "b")];
    for (const e of ends) expect(cs.some((c) => at(c, e[0], e[1]))).toBe(true);
    for (const c of cs) {
      expect(c.pose).toBe("play");
      expect(c.dir).toBe(at(c, ends[0]?.[0] ?? 0, ends[0]?.[1] ?? 0) ? "SE" : "NW");
    }
  });

  it("returns both players to their desks when it ends, desks reserved throughout", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    h.sim.startMatch(0);
    gseeded(h, "c");
    expect(at(one(h.sim, "c"), ...seatOf(GAMES, 2))).toBe(true); // a and b still hold desks 0 and 1
    expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
    expect(h.until(() => matches(h).length === 0, 45)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), ...seatOf(GAMES, 0)) && at(one(h.sim, "b"), ...seatOf(GAMES, 1)), 60)).toBe(true);
    h.tick(1);
    expect(one(h.sim, "a").pose).toBe("sit-idle");
  });

  it("frees a lounge seat while its sitter plays and the sitter goes back to the desk", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    const seatTiles = GAMES.loungeSeats.map((s) => `${s.tile.x + 0.5},${s.tile.y + 0.5}`);
    const onSofa = (id: string): boolean => seatTiles.includes(`${one(h.sim, id).x},${one(h.sim, id).y}`);
    expect(h.until(() => onSofa("a") && onSofa("b"), 60)).toBe(true);
    h.sim.startMatch(1);
    h.tick(1);
    expect(onSofa("a") || onSofa("b")).toBe(false);
    expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
    expect(h.until(() => matches(h).length === 0, 45)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), ...seatOf(GAMES, 0)) && at(one(h.sim, "b"), ...seatOf(GAMES, 1)), 60)).toBe(true);
  });

  it("ends early for both when either player starts working or needs input", () => {
    for (const act of ["working", "needs-input"] as const) {
      const h = harness({ layout: GAMES });
      gseeded(h, "a");
      gseeded(h, "b");
      h.sim.startMatch(0);
      expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
      h.sim.setActivity({ id: "b", activity: act });
      expect(matches(h)).toHaveLength(0);
      expect(h.until(() => at(one(h.sim, "a"), ...seatOf(GAMES, 0)) && at(one(h.sim, "b"), ...seatOf(GAMES, 1)), 60)).toBe(true);
      h.tick(1);
      expect(one(h.sim, "a").pose).toBe("sit-idle");
      expect(one(h.sim, "b").pose).toBe(act === "working" ? "sit-type" : "sit-idle");
    }
  });

  it("ends the match when a player's context ends; the partner goes back to the desk", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    h.sim.startMatch(0);
    expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
    h.sim.contextEnded({ id: "a" });
    expect(matches(h)).toHaveLength(0);
    expect(h.until(() => at(one(h.sim, "b"), ...seatOf(GAMES, 1)), 60)).toBe(true);
  });

  it("never picks interns, working workers or a lone idle worker", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "w", "working");
    h.sim.subagentStarted({ id: "i", parentId: "a" });
    h.tick(400);
    expect(matches(h)).toHaveLength(0);
    expect(h.sim.snapshot().chars.some((c) => c.visitor)).toBe(false);
  });

  it("startMatch with fewer than two idle workers brings two visitors from the door, who leave afterwards", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    expect(h.sim.startMatch(0)).toBe(true);
    const vis = () => h.sim.snapshot().chars.filter((c) => c.visitor);
    expect(vis()).toHaveLength(2);
    expect(vis().every((c) => c.name === "Visitor")).toBe(true);
    expect(h.until(() => matches(h).length === 1, 60)).toBe(true);
    expect(matches(h)[0]?.players.sort()).toEqual(vis().map((c) => c.key).sort());
    expect(h.sim.snapshot().chars.filter((c) => !c.visitor && c.pose === "play")).toHaveLength(0);
    expect(h.until(() => matches(h).length === 0, 45)).toBe(true);
    expect(h.until(() => vis().length === 0, 60)).toBe(true);
  });

  it("startMatch uses two idle workers when available, refuses a busy table and defaults to a free one", () => {
    const h = harness({ layout: GAMES });
    gseeded(h, "a");
    gseeded(h, "b");
    expect(h.sim.startMatch(0)).toBe(true);
    expect(h.sim.snapshot().chars.some((c) => c.visitor)).toBe(false);
    expect(h.sim.startMatch(0)).toBe(false);
    expect(h.sim.startMatch()).toBe(true); // second table, visitors
    expect(h.sim.startMatch()).toBe(false); // none free
    expect(h.sim.snapshot().chars.filter((c) => c.visitor)).toHaveLength(2);
  });

  it("is deterministic", () => {
    const run = () => {
      const h = harness({ layout: GAMES });
      gseeded(h, "a");
      gseeded(h, "b");
      gseeded(h, "c");
      h.tick(420);
      return h.sim.snapshot();
    };
    expect(run()).toEqual(run());
  });
});

function seatOf(layout: typeof GAMES, i: number): [number, number] {
  return [(layout.desks[i]?.seat.x ?? 0) + 0.5, (layout.desks[i]?.seat.y ?? 0) + 0.5];
}

describe("ambient crowd", () => {
  const ambient = (sim: OfficeSim): CharacterView[] => sim.snapshot().chars.filter((c) => c.id.startsWith("ambient:"));

  it("is off by default", () => {
    const h = harness();
    h.tick(5);
    expect(ambient(h.sim)).toHaveLength(0);
  });

  it("places the crowd on the first tick, some already sitting in the lounge, all tagged as visitors", () => {
    const h = harness({ ambient: 10 });
    const crowd = ambient(h.sim);
    expect(crowd).toHaveLength(10);
    expect(crowd.every((c) => c.visitor)).toBe(true);
    h.tick(0.2);
    const seats = new Set(OFFICE_LAYOUT.loungeSeats.map((s) => `${s.tile.x},${s.tile.y}`));
    const sitting = ambient(h.sim).filter((c) => c.pose === "sit-idle" && seats.has(`${Math.floor(c.x)},${Math.floor(c.y)}`));
    expect(sitting.length).toBeGreaterThan(0);
  });

  it("never puts two visitors on one lounge seat or machine", () => {
    const h = harness({ ambient: 14 });
    for (let s = 0; s < 120; s += 5) {
      h.tick(5);
      const still = ambient(h.sim).filter((c) => c.pose !== "walk");
      const tiles = still.map((c) => `${Math.floor(c.x)},${Math.floor(c.y)}`);
      expect(new Set(tiles).size).toBe(tiles.length);
    }
  });

  it("uses the arcades and starts ping-pong on its own, with no clicks or sessions", () => {
    const h = harness({ ambient: 10 });
    const arcade = new Set(OFFICE_LAYOUT.playSpots.filter((p) => p.kind === "arcade").map((p) => `${p.tile.x},${p.tile.y}`));
    let played = false, gamed = false;
    h.until(() => {
      const s = h.sim.snapshot();
      if (s.matches.length > 0) played = true;
      if (ambient(h.sim).some((c) => c.pose !== "walk" && arcade.has(`${Math.floor(c.x)},${Math.floor(c.y)}`))) gamed = true;
      return played && gamed;
    }, 300);
    expect(played).toBe(true);
    expect(gamed).toBe(true);
  });

  it("does not count against the worker cap and never leaves", () => {
    const h = harness({ ambient: 6 });
    h.tick(400);
    expect(ambient(h.sim)).toHaveLength(6);
  });
});

describe("play spots", () => {
  it("every arcade has a walkable spot in front, facing it; foosball tables have one per side", () => {
    const arcades = OFFICE_LAYOUT.placements.filter((p) => p.kind === "arcade");
    const spots = OFFICE_LAYOUT.playSpots;
    expect(spots.filter((s) => s.kind === "arcade")).toHaveLength(arcades.length);
    for (const s of spots) expect(OFFICE_LAYOUT.blocked(s.tile.x, s.tile.y)).toBe(false);
    const foos = OFFICE_LAYOUT.placements.filter((p) => p.kind === "foosball").length;
    expect(spots.filter((s) => s.kind === "foosball").length).toBe(foos * 2);
  });
});
