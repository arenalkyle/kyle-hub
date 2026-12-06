import { describe, expect, it, vi } from "vitest";
import { EventBus } from "../events";
import { aggregateInsights } from "./insights";
import { createInsightsService } from "./insightsService";
import type { DerivedRecord, PriceTable, RunIndexEntry } from "./types";

const PRICES: PriceTable = { m: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } };
const run = (runId: string, over: Partial<RunIndexEntry> = {}): RunIndexEntry => ({ runId, sessionId: runId, profile: "home", start: "2026-11-20T10:00:00.000Z", durationMs: 1, costUsd: 1, toolCalls: 0, errors: 0, denials: 0, repo: "r1", ...over });
const usage = (): DerivedRecord => ({ type: "usage", t: "2026-11-20T10:00:00.000Z", model: "m" });
const call = (over: Record<string, unknown>): DerivedRecord => ({ type: "tool_call", t: "2026-11-20T10:01:00.000Z", tool: "Bash", ok: true, resultTokens: 1_000_000, turn: 0, ...over });
const read = (over: Record<string, unknown>): DerivedRecord => ({ type: "file_read", t: "2026-11-20T10:01:00.000Z", pathRel: "a.ts", resultTokens: 100, turn: 0, ...over });

// Two usage records after turn 0 => each result with turn 0 is carried for 2 turns; cacheRead $1/M => 1M tokens = $2.
const rec = (...r: DerivedRecord[]): DerivedRecord[] => [...r, usage(), usage()];

describe("aggregateInsights", () => {
  const runs = [run("a"), run("b", { repo: "r2", accountId: "acc", start: "2026-10-01T00:00:00.000Z", costUsd: 3 })];
  const records = new Map<string, DerivedRecord[]>([
    ["a", rec(call({ cmdNorm: "npm test" }), call({ cmdNorm: "npm test", ok: false }), call({ tool: "Read", resultTokens: 0 }), read({ resultTokens: 100 }), read({ resultTokens: 300, ranged: true }), { type: "permission_denied", t: "2026-11-20T10:02:00.000Z", tool: "Bash", pattern: "rm build" }, call({ cmdNorm: "rm build", risk: "destructive", blocked: true, cmdRaw: "rm -rf build" }))],
    ["b", rec(call({ cmdNorm: "npm test" }), read({ pathRel: "a.ts" }), { type: "permission_denied", t: "2026-10-01T00:00:00.000Z", tool: "Bash", pattern: "rm build" })],
  ]);

  it("builds every table with runIds", () => {
    const r = aggregateInsights(runs, records, {}, PRICES);
    expect(r.commands[0]).toMatchObject({ key: "npm test", calls: 3, runs: 2, failures: 1, runIds: ["a", "b"] });
    expect(r.commands[0]?.carriedUsd).toBeCloseTo(6);
    const fa = r.files.find((f) => f.repo === "r1");
    expect(fa).toMatchObject({ reads: 2, wholeReads: 1, reReads: 1, avgTokens: 200, maxTokens: 300, runIds: ["a"] });
    expect(r.files.find((f) => f.repo === "r2")).toMatchObject({ reads: 1, reReads: 0 });
    expect(r.tools.find((t) => t.key === "Bash")?.calls).toBe(4);
    expect(r.blocked[0]).toMatchObject({ key: "rm build", count: 2, sessions: 2, lastSeen: "2026-11-20T10:02:00.000Z" });
    expect(r.risky[0]).toMatchObject({ command: "rm -rf build", risk: "destructive", attempts: 1, blocked: 1, runIds: ["a"] });
    expect(r.totals).toMatchObject({ runs: 2, costUsd: 4 });
    expect(r.totals.carriedUsd).toBeGreaterThan(0);
  });

  it("filters by repo, account and since", () => {
    expect(aggregateInsights(runs, records, { repo: "r1" }, PRICES).totals.runs).toBe(1);
    expect(aggregateInsights(runs, records, { accountId: "acc" }, PRICES).commands[0]?.runIds).toEqual(["b"]);
    expect(aggregateInsights(runs, records, { since: "2026-11-01" }, PRICES).totals.runs).toBe(1);
    expect(aggregateInsights(runs, records, { profile: "work" }, PRICES).commands).toEqual([]);
  });
});

describe("insights service", () => {
  it("caches per filter and drops the cache on run:ingested", async () => {
    const events = new EventBus();
    const runs = vi.fn(async () => [run("a")]);
    const records = vi.fn(async function* () {
      yield* rec(call({ cmdNorm: "ls" }));
    });
    const svc = createInsightsService(() => ({ runs, records }), events, () => PRICES);
    const changed = vi.fn();
    const busChanged = vi.fn();
    svc.onChange(changed);
    events.on("insights:changed", busChanged);

    const first = await svc.get({ repo: "r1" });
    expect(await svc.get({ repo: "r1" })).toBe(first);
    await svc.get({ repo: "r2" });
    expect(runs).toHaveBeenCalledTimes(2);

    events.emit("run:ingested", { runId: "a" });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(busChanged).toHaveBeenCalledTimes(1);
    expect(await svc.get({ repo: "r1" })).not.toBe(first);
    expect(runs).toHaveBeenCalledTimes(3);

    svc.dispose();
    events.emit("run:ingested", { runId: "a" });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
