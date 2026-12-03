import { describe, expect, it } from "vitest";
import { costOf, priceFor } from "./prices";
import { summarizeRun } from "./runIndex";

describe("priceFor", () => {
  it("knows current models without any settings", () => {
    expect(priceFor("claude-opus-5-5")).toEqual({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 });
    expect(priceFor("claude-sonnet-5")?.input).toBe(2);
  });
  it("matches suffixed ids to the longest known id, and unknown versions to the family", () => {
    expect(priceFor("claude-opus-5-5[1m]")?.input).toBe(4);
    expect(priceFor("claude-haiku-4-5-20251001")?.input).toBe(1);
    expect(priceFor("claude-opus-9")?.input).toBe(4);
  });
  it("lets settings override, and prices nothing that is not Claude", () => {
    expect(priceFor("claude-opus-5-5", { "claude-opus-5-5": { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } })?.input).toBe(1);
    expect(priceFor("<synthetic>")).toBeUndefined();
    expect(priceFor(undefined)).toBeUndefined();
  });
  it("costs tokens per million", () => {
    expect(costOf(priceFor("claude-opus-5-5")!, { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheRead: 1_000_000, cacheWrite: 0 })).toBeCloseTo(24.2);
  });
});

describe("summarizeRun costs", () => {
  it("prices usage records stored without a cost", () => {
    const e = summarizeRun("s-1", [
      { type: "run", t: "2026-12-01T00:00:00Z", profile: "home" },
      { type: "usage", t: "2026-12-01T00:01:00Z", model: "claude-sonnet-5-5", inputTokens: 1_000_000, outputTokens: 0, cacheRead: 0, cacheWrite: 0 },
      { type: "usage", t: "2026-12-01T00:02:00Z", model: "claude-sonnet-5-5", costUsd: 0.5, inputTokens: 9, outputTokens: 9, cacheRead: 0, cacheWrite: 0 },
    ]);
    expect(e?.costUsd).toBeCloseTo(2.5);
  });
});
