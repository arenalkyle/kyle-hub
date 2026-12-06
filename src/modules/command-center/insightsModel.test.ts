import { describe, expect, it } from "vitest";
import type { InsightsResult } from "../../core/logs/insights";
import type { RunIndexEntry } from "../../core/logs/types";
import { applyRefresh, applySort, COLUMNS, defaultSort, filterOptions, formatTokens, formatUsd, initialState, rowKey, sessionsFor, setFilter, setTab, sortOf, tabRows, toggleExpanded, toggleSort, toInsightsFilter } from "./insightsModel";

const cmd = (key: string, calls: number, carriedUsd = 0) => ({ key, calls, runs: 1, failures: 0, resultTokens: calls * 100, carriedUsd, runIds: ["a"] });
const run = (runId: string, start: string, extra: Partial<RunIndexEntry> = {}): RunIndexEntry => ({ runId, sessionId: runId, profile: "home", start, durationMs: 0, costUsd: 0, toolCalls: 0, errors: 0, denials: 0, ...extra }) as RunIndexEntry;

describe("format", () => {
  it("tokens and dollars", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1234)).toBe("1.2k");
    expect(formatTokens(3_400_000)).toBe("3.4M");
    expect(formatUsd(0.214)).toBe("$0.21");
  });
});

describe("applySort", () => {
  const rows = [cmd("b", 2), cmd("A", 5), cmd("c", 5)];
  it("numeric desc is stable on ties", () => {
    expect(applySort(rows, { key: "calls", dir: "desc" }, COLUMNS.commands).map((r) => r.key)).toEqual(["A", "c", "b"]);
  });
  it("strings sort case-insensitively and do not mutate", () => {
    expect(applySort(rows, { key: "key", dir: "asc" }, COLUMNS.commands).map((r) => r.key)).toEqual(["A", "b", "c"]);
    expect(rows.map((r) => r.key)).toEqual(["b", "A", "c"]);
  });
  it("unknown key keeps order", () => {
    expect(applySort(rows, { key: "nope", dir: "asc" }, COLUMNS.commands)).toEqual(rows);
  });
});

describe("state", () => {
  it("defaults", () => {
    const s = initialState();
    expect(s.filter.range).toBe("7d");
    expect(sortOf(s, "commands")).toEqual(defaultSort("commands"));
  });
  it("toggleSort flips, then picks a new column with a sensible direction", () => {
    let s = toggleSort(initialState(), "commands", "carriedUsd");
    expect(sortOf(s, "commands").dir).toBe("asc");
    s = toggleSort(s, "commands", "key");
    expect(sortOf(s, "commands")).toEqual({ key: "key", dir: "asc" });
    s = toggleSort(s, "commands", "calls");
    expect(sortOf(s, "commands")).toEqual({ key: "calls", dir: "desc" });
  });
  it("sorts are kept per tab and survive tab and filter changes", () => {
    let s = toggleSort(initialState(), "files", "reads");
    s = setFilter(setTab(toggleExpanded(s, "files:x"), "tools"), { repo: "r" });
    expect(sortOf(s, "files").key).toBe("reads");
    expect(s.expanded).toEqual(["files:x"]);
    expect(toggleExpanded(s, "files:x").expanded).toEqual([]);
  });
  it("rowKey is tab-prefixed", () => {
    expect(rowKey("tools", { key: "Bash" })).toBe("tools:Bash");
  });
});

describe("filters and sessions", () => {
  it("toInsightsFilter computes since", () => {
    const f = toInsightsFilter({ range: "24h", repo: "r" }, Date.parse("2026-12-05T12:00:00Z"), "home");
    expect(f).toEqual({ repo: "r", profile: "home", since: "2026-12-04T12:00:00.000Z" });
  });
  it("filterOptions are distinct and sorted", () => {
    expect(filterOptions([run("1", "x", { repo: "b", accountId: "z" }), run("2", "x", { repo: "a" }), run("3", "x", { repo: "b" })])).toEqual({ repos: ["a", "b"], accounts: ["z"] });
  });
  it("sessionsFor matches runIds, newest first, skipping unknown", () => {
    const m = new Map([run("1", "2026-01-01T00:00:00Z"), run("2", "2026-02-01T00:00:00Z")].map((r) => [r.runId, r] as const));
    expect(sessionsFor({ runIds: ["1", "9", "2"] }, m).map((r) => r.runId)).toEqual(["2", "1"]);
  });
  it("tabRows sorts a result table", () => {
    const res = { commands: [cmd("x", 1), cmd("y", 9)], files: [], tools: [], blocked: [], risky: [], totals: { runs: 0, costUsd: 0, carriedUsd: 0 } } as InsightsResult;
    expect(tabRows(res, "commands", { key: "calls", dir: "desc" }).map((r) => r.key)).toEqual(["y", "x"]);
  });
});

describe("applyRefresh", () => {
  const result = (keys: string[]) => ({ commands: keys.map((k) => cmd(k, 1)), files: [], tools: [], blocked: [], risky: [] }) as unknown as InsightsResult;
  it("keeps tab, sorts, filter and scroll and prunes vanished expanded keys", () => {
    let s = setTab(initialState(), "tools");
    s = toggleSort(s, "tools", "calls");
    s = setFilter(s, { repo: "r", range: "30d" });
    s = { ...s, scroll: 240 };
    s = toggleExpanded(toggleExpanded(s, rowKey("commands", { key: "gone" })), rowKey("commands", { key: "stay" }));
    const next = applyRefresh(s, result(["stay", "new"]));
    expect(next.expanded).toEqual(["commands:stay"]);
    expect({ ...next, expanded: [] }).toEqual({ ...s, expanded: [] });
  });
  it("returns the same state when nothing vanished", () => {
    const s = toggleExpanded(initialState(), "commands:a");
    expect(applyRefresh(s, result(["a"]))).toBe(s);
  });
});
