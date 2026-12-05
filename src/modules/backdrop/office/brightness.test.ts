import { describe, expect, it } from "vitest";
import { officeBrightness } from "./brightness";

describe("officeBrightness", () => {
  it("maps 0..100 to 0..1, clamps, and defaults malformed values to 60", () => {
    expect(officeBrightness(0)).toBe(0);
    expect(officeBrightness(100)).toBe(1);
    expect(officeBrightness(250)).toBe(1);
    expect(officeBrightness(-5)).toBe(0);
    expect(officeBrightness("bright")).toBe(0.6);
    expect(officeBrightness(undefined)).toBe(0.6);
  });
});
