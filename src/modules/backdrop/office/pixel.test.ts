import { describe, expect, it } from "vitest";
import { colourWord, mirrorRows, overlayRows, shearRows, sprite, splitRows } from "./pixel";

describe("sprite parsing", () => {
  const pal = { a: "#ff0000", b: "#00ff00" };

  it("trims rows, drops blanks and maps '.' to transparent", () => {
    const s = sprite(`
      a.b
      .a.
    `, pal);
    expect(s.w).toBe(3);
    expect(s.h).toBe(2);
    expect(s.px[1]).toBe(0);
    expect(s.px[0]).toBe(colourWord("#ff0000"));
    expect(s.px[2]).toBe(colourWord("#00ff00"));
  });

  it("rejects ragged rows and unknown slots", () => {
    expect(() => sprite(["aa", "a"], pal)).toThrow(/width/);
    expect(() => sprite(["az"], pal)).toThrow(/no palette slot 'z'/);
  });

  it("packs colours as little-endian ABGR with alpha", () => {
    expect(colourWord("#ff0000")).toBe(0xff0000ff);
    expect(colourWord("#00ff0080")).toBe(0x8000ff00);
    expect(colourWord("#000000")).toBe(0xff000000);
  });

  it("splitRows keeps non-empty trimmed lines", () => {
    expect(splitRows("  ab \n\n  cd\n")).toEqual(["ab", "cd"]);
  });
});

describe("row helpers", () => {
  it("mirrors each row", () => {
    expect(mirrorRows(["abc", "x.."])).toEqual(["cba", "..x"]);
  });

  it("overlays non-transparent cells only", () => {
    expect(overlayRows(["aaa", "aaa"], ["x.x"])).toEqual(["xax", "aaa"]);
  });

  it("shears columns down by floor(k / 2) and grows by ceil(w / 2)", () => {
    const out = shearRows(["ab", "cd"], 2);
    expect(out.length).toBe(2 + 1);
    expect(out[0]).toBe("ab");
    expect(out[1]).toBe("cd");
    const wide = shearRows(Array.from({ length: 4 }, () => "x".repeat(16)));
    expect(wide.length).toBe(4 + 8);
    expect(wide[0]?.[0]).toBe("x");
    expect(wide[0]?.[15]).toBe(".");
    expect(wide[7]?.[15]).toBe("x");
  });
});
