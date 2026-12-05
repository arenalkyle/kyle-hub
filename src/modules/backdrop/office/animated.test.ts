import { describe, expect, it } from "vitest";
import { ballAt, LEG_MS } from "./animated";

const table = { x: 3, y: 27, w: 3, h: 2 };

describe("rally ball", () => {
  it("travels end to end, alternating direction, bouncing on the table and clearing the net", () => {
    const m = { startedAt: 1000 };
    const a = ballAt(table, m, 1000);
    const b = ballAt(table, m, 1000 + LEG_MS - 1);
    expect(a.x).toBeLessThan(table.x + 0.2);
    expect(b.x).toBeGreaterThan(table.x + table.w - 0.2);
    expect(ballAt(table, m, 1000 + LEG_MS * 1.99).x).toBeLessThan(table.x + 0.3); // second leg heads back
    const net = ballAt(table, m, 1000 + LEG_MS * 0.5);
    expect(net.z).toBeGreaterThan(19);
    const bounce = ballAt(table, m, 1000 + LEG_MS * 0.75);
    expect(bounce.z).toBeCloseTo(14.5, 1);
    for (let t = 0; t < 4 * LEG_MS; t += 25) expect(ballAt(table, m, 1000 + t).z).toBeGreaterThanOrEqual(14.4);
  });
});
