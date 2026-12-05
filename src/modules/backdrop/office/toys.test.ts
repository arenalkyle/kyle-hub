import { afterEach, describe, expect, it } from "vitest";
import { eveningOn, getLightOverride, nextLight, quip, RUSTLE_MS, rustleOffset, setLightOverride, ToyState } from "./toys";

afterEach(() => setLightOverride(undefined));

describe("toy toggles", () => {
  it("lamps toggle per desk", () => {
    const t = new ToyState();
    expect(t.lampOn("d1")).toBe(false);
    expect(t.toggleLamp("d1")).toBe(true);
    expect(t.lampOn("d2")).toBe(false);
    expect(t.toggleLamp("d1")).toBe(false);
  });

  it("CRT static is on until toggled off", () => {
    const t = new ToyState();
    expect(t.crtStatic("c")).toBe(true);
    expect(t.toggleCrt("c")).toBe(false);
    expect(t.crtStatic("c")).toBe(false);
    expect(t.toggleCrt("c")).toBe(true);
  });

  it("timed animations report progress then end", () => {
    const t = new ToyState();
    expect(t.progress("p", 0, RUSTLE_MS)).toBeUndefined();
    t.start("p", 1000);
    expect(t.progress("p", 1000 + RUSTLE_MS / 2, RUSTLE_MS)).toBeCloseTo(0.5);
    expect(t.progress("p", 1000 + RUSTLE_MS + 1, RUSTLE_MS)).toBeUndefined();
    expect(t.progress("p", 1000 + 10, RUSTLE_MS)).toBeUndefined(); // finished ones are forgotten
  });

  it("rustle sways while running and rests at 0", () => {
    expect(rustleOffset(undefined)).toBe(0);
    expect(rustleOffset(0)).toBe(0);
    const swing = Array.from({ length: 20 }, (_, i) => rustleOffset(i / 20));
    expect(swing.some((v) => v !== 0)).toBe(true);
    expect(Math.max(...swing.map(Math.abs))).toBeLessThanOrEqual(2);
  });

  it("quips are deterministic", () => {
    expect(quip("vending", 3)).toBe(quip("vending", 3));
    expect(quip("coffeeMachine", 0)).not.toBe("");
  });
});

describe("light switch", () => {
  it("overrides the theme and toggles from what is shown", () => {
    expect(eveningOn(true, undefined)).toBe(true);
    expect(eveningOn(true, "day")).toBe(false);
    expect(eveningOn(false, "evening")).toBe(true);
    expect(nextLight(true, undefined)).toBe("day");
    expect(nextLight(false, undefined)).toBe("evening");
    expect(nextLight(true, "day")).toBe("evening");
  });

  it("persistence choice: held in module memory (survives new scenes and theme changes), never written to storage", () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { setItem: (k: string, v: string) => store.set(k, v), getItem: () => null };
    try {
      setLightOverride("day");
      new ToyState(); // a remounted scene
      expect(getLightOverride()).toBe("day");
      expect(eveningOn(true, getLightOverride())).toBe(false); // the switch wins over a dark theme
      expect(store.size).toBe(0);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
