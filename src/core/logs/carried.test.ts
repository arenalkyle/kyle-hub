import { describe, expect, it } from "vitest";
import { withCarried } from "./carried";
import type { DerivedRecord } from "./types";

const u = (model = "claude-test-1"): DerivedRecord => ({ type: "usage", t: "x", model });
const PRICES = { "claude-test-1": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } };

describe("withCarried", () => {
  it("multiplies result tokens by later turns and prices at cache-read", () => {
    const recs: DerivedRecord[] = [u(), { type: "tool_call", t: "x", tool: "Read", resultTokens: 1000, turn: 1 }, u(), u(), u()];
    const out = withCarried(recs, PRICES);
    expect(out[1]).toMatchObject({ carriedTokens: 3000 });
    expect(out[1]?.carriedUsd).toBeCloseTo(0.0009, 10);
  });
  it("is correct as the run grows and does not mutate", () => {
    const call: DerivedRecord = { type: "file_read", t: "x", pathRel: "a", resultTokens: 10, turn: 1 };
    const early = [u(), call, u()];
    expect(withCarried(early, PRICES)[1]?.carriedTokens).toBe(10);
    expect(withCarried([...early, u(), u()], PRICES)[1]?.carriedTokens).toBe(30);
    expect(call.carriedTokens).toBeUndefined();
  });
  it("a call made on the last turn carries nothing; records without sizes pass through", () => {
    const old: DerivedRecord = { type: "tool_call", t: "x", tool: "Bash" };
    const out = withCarried([u(), { type: "tool_call", t: "x", tool: "Bash", resultTokens: 5, turn: 1 }, old], PRICES);
    expect(out[1]?.carriedTokens).toBe(0);
    expect(out[2]).toBe(old);
  });
  it("omits dollars for unpriced models", () => {
    const out = withCarried([u("<synthetic>"), { type: "tool_call", t: "x", tool: "Read", resultTokens: 4, turn: 0 }]);
    expect(out[1]).toMatchObject({ carriedTokens: 4 });
    expect(out[1]?.carriedUsd).toBeUndefined();
  });
});
