import { describe, expect, it, vi } from "vitest";
import { ccBrain, ccQueue, ccRetro, ccSpend, ccSystem, createCcDataStore } from "./ccData";
import type { SensorSample } from "./sensors";
import type { CommandCenterModel } from "./model";

const sample = (cpu: number, gpu = true): SensorSample => ({ at: 1, cpuLoad: cpu, ramUsedGb: 8, ramTotalGb: 16, ...(gpu ? { gpu: { name: "G", load: 5, memUsedMb: 1, memTotalMb: 2, tempC: 50, powerW: 20 } } : {}) });

describe("ccData store", () => {
  it("snapshot, subscribe and publish merge", () => {
    const s = createCcDataStore();
    const cb = vi.fn();
    const off = s.subscribe(cb);
    s.publish({ queue: { triage: 1, running: 0, needsYou: 0, queue: 2 } });
    s.publish({ spend: { today: 1, last7: 1, last30: 1, daily: [1] } });
    expect(cb).toHaveBeenCalledTimes(2);
    expect(s.snapshot().queue?.queue).toBe(2);
    expect(s.snapshot().spend?.today).toBe(1);
    off();
    s.publish({});
    expect(cb).toHaveBeenCalledTimes(2);
  });
  it("a throwing subscriber does not break the others", () => {
    const s = createCcDataStore();
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ok = vi.fn();
    s.subscribe(() => { throw new Error("x"); });
    s.subscribe(ok);
    s.publish({});
    expect(ok).toHaveBeenCalled();
    err.mockRestore();
  });
  it("runRetro calls the runner the view registered, and is a no-op without one", () => {
    const s = createCcDataStore();
    expect(() => s.runRetro()).not.toThrow();
    const run = vi.fn();
    s.setRetroRunner(run);
    s.runRetro();
    expect(run).toHaveBeenCalledOnce();
    s.setRetroRunner(undefined);
    s.runRetro();
    expect(run).toHaveBeenCalledOnce();
  });
  it("counts sessions closed per local day", () => {
    const s = createCcDataStore();
    s.sessionEnded(new Date(2026, 11, 5, 9));
    s.sessionEnded(new Date(2026, 11, 5, 10));
    expect(s.snapshot().sessionsClosedToday).toBe(2);
    s.sessionEnded(new Date(2026, 11, 6, 1));
    expect(s.snapshot().sessionsClosedToday).toBe(1);
  });
});

describe("snapshot builders", () => {
  it("system: latest sample plus histories; empty gives undefined", () => {
    expect(ccSystem([])).toBeUndefined();
    const sys = ccSystem([sample(10), sample(30, false)])!;
    expect(sys.cpu).toBe(30);
    expect(sys.gpu).toBeUndefined();
    expect(sys.history.cpu).toEqual([10, 30]);
    expect(sys.history.gpuLoad).toEqual([5, 0]);
  });
  it("spend: totals and the daily series", () => {
    const now = new Date(2026, 11, 5, 12);
    const r = ccSpend([{ day: "2026-12-04", costUsd: 2 }, { day: "2026-12-05", costUsd: 3 }], now);
    expect(r).toMatchObject({ today: 3, last7: 5, last30: 5, daily: [2, 3] });
  });
  it("brain: counts the live samples", () => {
    const now = 10_000_000;
    const b = ccBrain(80, { docs: 4, scripts: 1, skills: 2, agents: 3 } as never, [{ at: now - 1000, kind: "read", path: "a.md", sessionId: "s" }, { at: now - 1000, kind: "write", sessionId: "s" }, { at: now - 1000, kind: "human", path: "b.md" }], now);
    expect(b).toMatchObject({ score: 80, docs: 4, notesRead: 1, writes: 1, humanOpens: 1, activeAgents: 1 });
    expect(ccBrain(undefined, undefined, [], now).score).toBeUndefined();
  });
  it("queue and retro", () => {
    const m = { tiles: [{ id: "triage", label: "", value: "3", state: "ok" }, { id: "queue", label: "", value: "x", state: "disabled" }] } as unknown as CommandCenterModel;
    expect(ccQueue(m)).toEqual({ triage: 3, running: 0, needsYou: 0, queue: 0 });
    expect(ccRetro({ state: "disabled" }, undefined)).toBeUndefined();
    expect(ccRetro({ state: "ok", value: { sessionsSince: 4, nudgeAt: 5, lastNote: "n.md" } }, { state: "running", text: "t" })).toEqual({ sessionsSince: 4, nudgeAt: 5, lastNote: "n.md", run: { state: "running", text: "t" } });
  });
});
