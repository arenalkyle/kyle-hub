import { describe, expect, it } from "vitest";
import { appearanceOf, fnv1a } from "./appearance";

describe("appearanceOf", () => {
  it("uses FNV-1a 32-bit hashes", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
  });

  it("is deterministic per id and stays in range", () => {
    for (let i = 0; i < 50; i++) {
      const id = `session-${i}`;
      const a = appearanceOf(id);
      expect(appearanceOf(id)).toEqual(a);
      expect(a.outfit).toBeGreaterThanOrEqual(0);
      expect(a.outfit).toBeLessThanOrEqual(7);
      expect(a.skin).toBeLessThanOrEqual(4);
      expect(a.hairStyle).toBeLessThanOrEqual(3);
      expect(a.hairColor).toBeLessThanOrEqual(5);
      expect(a.shirt).toBeUndefined();
    }
  });

  it("uses the pane colour as shirt", () => {
    expect(appearanceOf("abc", "#ff8800").shirt).toBe("#ff8800");
    expect(appearanceOf("abc", "#ff8800")).toEqual({ ...appearanceOf("abc"), shirt: "#ff8800" });
  });
});
