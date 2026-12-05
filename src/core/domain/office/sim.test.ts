import { describe, expect, it } from "vitest";
import { OFFICE_LAYOUT } from "./layout";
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
  const seats = [7, 12, 17].flatMap((y) => [8, 13, 18, 23, 28].map((x) => [x, y] as const));
  const s = seats[i] ?? [0, 0];
  return [s[0] + 0.5, s[1] + 0.5];
};

describe("OfficeSim seating", () => {
  it("seeds a worker straight into the first desk", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    const c = one(h.sim, "a");
    expect([c.x, c.y, c.dir, c.pose]).toEqual([8.5, 7.5, "NE", "sit-idle"]);
  });

  it("walks in, tours one or two stops, then sits at a desk", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A" });
    h.tick(0.1);
    expect(one(h.sim, "a").pose).toBe("walk");
    let toured = false;
    const ok = h.until(() => {
      const c = one(h.sim, "a");
      if (c.x >= 13 && c.y <= 2) toured = true;
      return at(c, 8.5, 7.5) && c.pose === "sit-idle";
    }, 90);
    expect(ok).toBe(true);
    expect(toured).toBe(true);
  });

  it("fills desks, then standing slots, then floor overflow", () => {
    const h = harness();
    for (let i = 0; i < 15; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    h.tick(0.1);
    for (let i = 0; i < 15; i++) expect(at(one(h.sim, `w${i}`), ...seatCentre(i))).toBe(true);
    h.sim.contextStarted({ id: "s0", name: "s", seeded: true });
    h.tick(0.1);
    expect(at(one(h.sim, "s0"), 1.5, 6.5)).toBe(true);
    expect(one(h.sim, "s0").pose).toBe("stand");
    for (let i = 1; i < 8; i++) h.sim.contextStarted({ id: `s${i}`, name: "s", seeded: true });
    h.sim.contextStarted({ id: "o1", name: "o", seeded: true });
    h.tick(0.1);
    const o = one(h.sim, "o1");
    expect(o.x).toBeGreaterThanOrEqual(2.5);
    expect(o.x).toBeLessThanOrEqual(5.5);
    expect(o.y).toBeGreaterThanOrEqual(4.5);
    expect(o.y).toBeLessThanOrEqual(14.5);
    expect(o.pose).toBe("stand");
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
    const h = harness();
    for (let i = 0; i < 16; i++) h.sim.contextStarted({ id: `w${i}`, name: "w", seeded: true });
    h.tick(0.1);
    expect(one(h.sim, "w15").pose).toBe("stand");
    h.sim.setActivity({ id: "w15", activity: "working" });
    h.tick(0.1);
    expect(one(h.sim, "w15").pose).toBe("sit-type");
  });
});

describe("OfficeSim trips and wandering", () => {
  it("read sends a seated worker to the nearest bookshelf, pauses, and returns", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "read" });
    expect(h.until(() => at(one(h.sim, "a"), 4.5, 1.5) && one(h.sim, "a").pose === "stand", 10)).toBe(true);
    expect(h.until(() => at(one(h.sim, "a"), 8.5, 7.5) && one(h.sim, "a").pose === "sit-idle", 20)).toBe(true);
  });

  it("search sends a seated worker to the nearest filing cabinet", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "search" });
    expect(h.until(() => at(one(h.sim, "a"), 7.5, 1.5) && one(h.sim, "a").pose === "stand", 10)).toBe(true);
  });

  it("ignores writes and access within 8 s of the last trip", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.tick(0.1);
    h.sim.access({ id: "a", kind: "write" });
    h.tick(1);
    expect(at(one(h.sim, "a"), 8.5, 7.5)).toBe(true);
    h.sim.access({ id: "a", kind: "search" });
    const t0 = h.now;
    h.until(() => one(h.sim, "a").pose === "stand", 10);
    h.until(() => one(h.sim, "a").pose === "sit-idle", 20);
    expect(h.now - t0).toBeLessThan(8000);
    h.sim.access({ id: "a", kind: "search" });
    h.tick(0.5);
    expect(at(one(h.sim, "a"), 8.5, 7.5)).toBe(true);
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
      if (!at(one(h.sim, "a"), 8.5, 7.5)) away = true;
    }
    expect(away).toBe(false);

    const idle = harness();
    idle.sim.contextStarted({ id: "b", name: "B", seeded: true });
    let left = false;
    for (let t = 0; t < 1300; t++) {
      idle.tick(0.1);
      if (!at(one(idle.sim, "b"), 8.5, 7.5)) left = true;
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
    expect(at(one(h.sim, "a"), 3.5, 2.5)).toBe(true);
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
  it("sits on the parent's stool and hands over without counting", () => {
    const h = harness();
    h.sim.contextStarted({ id: "a", name: "A", seeded: true });
    h.sim.subagentStarted({ id: "s1", parentId: "a", name: "S" });
    expect(h.until(() => at(one(h.sim, "s1"), 9.5, 7.5) && one(h.sim, "s1").pose.startsWith("sit"), 40)).toBe(true);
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
    expect(at(one(h.sim, "s1"), 9.5, 7.5)).toBe(true);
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
