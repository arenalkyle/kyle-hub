import { describe, expect, it } from "vitest";
import type { CcSnapshot } from "../../../core/domain/ccData";
import { arcadeScoreLine, bossPanel, brainPanel, doorNext, doorPanel, doorStart, queuePanel, retroButton, spendPanel, spendQuip, systemPanel } from "./panels";

const full: CcSnapshot = {
  at: 1,
  system: { cpu: 42, ramUsedGb: 12.34, ramTotalGb: 32, gpu: { name: "RTX", load: 10, memUsedMb: 2000, memTotalMb: 8000, tempC: 55, powerW: 90 }, history: { cpu: [1, 2, 3], ram: [1, 2], gpuLoad: [1], gpuTemp: [1] } },
  brain: { score: 87, docs: 10, scripts: 2, skills: 3, agents: 1, notesRead: 5, humanOpens: 2, writes: 1, searches: 4, activeAgents: 2 },
  spend: { today: 1.5, last7: 9, last30: 40, daily: [1, 2, 3] },
  usage: [{ accountId: "a", label: "Home", source: "estimate", bars: [{ id: "session", label: "Session", percent: 40, reset: "1h" }] }],
  queue: { triage: 2, running: 3, needsYou: 1, queue: 5 },
  retro: { lastRetroAt: new Date(Date.now() - 3 * 3_600_000).toISOString(), sessionsSince: 7, nudgeAt: 5, lastNote: "Brain/retros/x.md" },
};

describe("panel builders", () => {
  it("system rows carry sparklines", () => {
    const m = systemPanel(full);
    expect(m.title).toBe("System · RTX");
    expect(m.rows.find((r) => r.label === "CPU")).toMatchObject({ value: "42%", series: [1, 2, 3] });
    expect(m.rows.find((r) => r.label === "RAM")?.value).toBe("12.3 / 32 GB");
  });
  it("degrades without data", () => {
    expect(systemPanel({ at: 0 }).notes[0]).toMatch(/Sampling/);
    for (const f of [brainPanel, queuePanel]) expect(f({ at: 0 }).notes[0]).toMatch(/off/);
    expect(spendPanel({ at: 0 }).notes[0]).toMatch(/off/);
  });
  it("brain shows score bar and vitals", () => {
    const m = brainPanel(full);
    expect(m.rows[0]).toMatchObject({ label: "Health score", bar: 87 });
    expect(m.rows.map((r) => r.label)).toContain("Active agents (5 min)");
  });
  it("spend shows totals, a 30 day series and per-account usage", () => {
    const m = spendPanel(full);
    expect(m.rows.map((r) => r.value)).toEqual(["$1.50", "$9.00", "$40.00", "40%"]);
    expect(m.rows[2]?.series).toEqual([1, 2, 3]);
    expect(m.rows[3]).toMatchObject({ label: "Home · Session", bar: 40, sub: "resets in 1h" });
  });
  it("queue has the Tickets button", () => {
    const m = queuePanel(full);
    expect(m.rows.map((r) => r.value)).toEqual(["2", "5", "3", "1"]);
    expect(m.buttons[0]?.id).toBe("tickets");
  });
  it("quips and arcade score", () => {
    expect(arcadeScoreLine(undefined, 4)).toBe("4 sessions closed today");
    expect(arcadeScoreLine(1, 4)).toBe("1 session closed today");
    expect(spendQuip(undefined)).toBeUndefined();
    expect(spendQuip(2)).toContain("$2.00");
  });
});

describe("boss retro button", () => {
  it("has one label per state, disabled only while running", () => {
    expect(retroButton(undefined)).toMatchObject({ text: "Run retro" });
    expect(retroButton({ state: "running", text: "" })).toMatchObject({ disabled: true });
    expect(retroButton({ state: "done", text: "" }).text).toBe("Run again");
    expect(retroButton({ state: "error", text: "" })).toMatchObject({ text: "Retry retro" });
    expect(retroButton({ state: "done", text: "" }).disabled).toBeUndefined();
  });
  it("links the latest note and shows papers, run text and nudge", () => {
    const m = bossPanel({ ...full, retro: { ...full.retro!, run: { state: "error", text: "Retro failed: x" } } }, 6, Date.now());
    expect(m.buttons.map((b) => b.id)).toEqual(["retro-run", "retro-note"]);
    expect(m.notes).toEqual(["Retro failed: x"]);
    expect(m.tone).toBe("error");
    expect(m.rows.map((r) => r.value)).toEqual(["3 h ago", "7", "6"]);
    expect(m.rows[1]?.sub).toBe("time for a retro");
  });
  it("no note link without a note, and a clear message when retro is off", () => {
    expect(bossPanel({ at: 0, retro: { sessionsSince: 0, nudgeAt: 5 } }, 0, 0).buttons.map((b) => b.id)).toEqual(["retro-run"]);
    expect(bossPanel({ at: 0 }, 2, 0).buttons).toEqual([]);
  });
});

describe("door confirm flow", () => {
  const opts = { canStartSession: true, nextTicket: "TIX-1" };
  it("nothing starts until yes from the confirm step", () => {
    let s = doorStart;
    expect(doorPanel(s, opts).buttons.map((b) => b.id)).toEqual(["door-session", "door-ticket"]);
    expect(doorNext(s, { type: "yes" })).toBe(s);
    s = doorNext(s, { type: "begin", choice: "session" });
    expect(s.step).toBe("confirm");
    expect(doorPanel(s, opts).notes[0]).toMatch(/Really start a new Claude session/);
    expect(doorNext(s, { type: "cancel" })).toEqual(doorStart);
    s = doorNext(s, { type: "yes" });
    expect(s.step).toBe("starting");
    expect(doorNext(s, { type: "yes" })).toBe(s);
    expect(doorPanel(s, opts).buttons[0]?.disabled).toBe(true);
    expect(doorNext(s, { type: "ok", message: "Started." })).toEqual({ step: "done", message: "Started." });
    expect(doorNext(s, { type: "fail", message: "boom" })).toEqual({ step: "error", message: "boom" });
  });
  it("confirm names the ticket when launching one; unavailable services leave a message", () => {
    const s = doorNext(doorStart, { type: "begin", choice: "ticket" });
    expect(doorPanel(s, opts).notes[0]).toMatch(/launch TIX-1/);
    expect(doorPanel(doorStart, { canStartSession: false }).buttons).toEqual([]);
    expect(doorPanel(doorStart, { canStartSession: false }).notes[0]).toMatch(/off/);
  });
  it("can start again after done or an error", () => {
    const err = { step: "error", message: "x" } as const;
    expect(doorNext(err, { type: "begin", choice: "session" }).step).toBe("confirm");
  });
});
