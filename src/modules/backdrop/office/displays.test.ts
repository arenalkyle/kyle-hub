import { describe, expect, it } from "vitest";
import { sparkColumns } from "../../../core/domain/spark";
import { displaysFrom, drawBoardScore, drawNoteCounts, drawSpendScreen, ledRateFromCpu, scoreColour, sweepColumns, textCells, textWidth, TV_CYCLE_MS } from "./displays";

/** Records fillRect calls with the current fill colour. */
function recorder(): { g: CanvasRenderingContext2D; rects: { x: number; y: number; w: number; h: number; c: string }[] } {
  const rects: { x: number; y: number; w: number; h: number; c: string }[] = [];
  const g = { fillStyle: "", fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, c: String(this.fillStyle) }); } };
  return { g: g as unknown as CanvasRenderingContext2D, rects };
}
const area = { x: 0, y: 0, w: 12, h: 16, skew: 0.5 };

describe("pixel font text", () => {
  it("lays glyphs out on a 4 px advance", () => {
    const cells = textCells("11");
    expect(Math.max(...cells.map((c) => c.i))).toBeGreaterThanOrEqual(4);
    expect(textWidth("100")).toBe(11);
    expect(textCells("~")).toEqual([]);
  });
});

describe("sparkColumns", () => {
  it("resamples to n columns scaled to the height", () => {
    expect(sparkColumns([0, 5, 10], 3, 10)).toEqual([0, 5, 10]);
    expect(sparkColumns([10], 4, 8)).toEqual([8, 8, 8, 8]);
    expect(sparkColumns([], 4, 8)).toEqual([]);
    expect(sparkColumns([0, 0], 2, 8)).toEqual([0, 0]);
  });
});

describe("displays", () => {
  it("maps a snapshot and reports nothing when ccData is off", () => {
    expect(displaysFrom(undefined)).toEqual({});
    const d = displaysFrom({ at: 1, spend: { today: 1, last7: 1, last30: 1, daily: [1, 2] }, brain: { score: 80, docs: 0, scripts: 0, skills: 0, agents: 0, notesRead: 0, humanOpens: 0, writes: 0, searches: 0, activeAgents: 0 }, queue: { triage: 1, running: 2, needsYou: 3, queue: 4 } });
    expect(d).toEqual({ spend: [1, 2], brainScore: 80, notes: { triage: 1, queue: 4, needs: 3 } });
  });
  it("LED rate grows with CPU and is clamped", () => {
    expect(ledRateFromCpu(0)).toBeLessThan(ledRateFromCpu(50));
    expect(ledRateFromCpu(500)).toBe(ledRateFromCpu(100));
    expect(ledRateFromCpu(-5)).toBe(0.5);
  });
  it("score colour bands", () => {
    expect(scoreColour(90)).not.toBe(scoreColour(60));
    expect(scoreColour(60)).not.toBe(scoreColour(10));
  });
  it("draws the spend chart with today's column highlighted, within the area", () => {
    const { g, rects } = recorder();
    // 5 s into the cycle the sweep is done; 5000 / 500 is even, so today's point is in its amber blink
    drawSpendScreen(g, { x: 0, y: 0, w: 43, h: 25, skew: 0.5 }, 100, 100, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 30, 5000);
    expect(rects.some((r) => r.c === "#ffd24b")).toBe(true);
    expect(rects.every((r) => r.x >= 100 && r.x < 143)).toBe(true);
  });
  it("sweeps the line in at the start of each cycle, then shows every column", () => {
    expect(sweepColumns(30, 0)).toBe(0);
    expect(sweepColumns(30, 1250)).toBeGreaterThan(5);
    expect(sweepColumns(30, 1250)).toBeLessThan(30);
    expect(sweepColumns(30, 4000)).toBe(30);
    expect(sweepColumns(30, TV_CYCLE_MS + 4000)).toBe(30);
  });
  it("the 7-day TV charts only the last 7 days; no data shows the label without a chart", () => {
    const daily = Array.from({ length: 30 }, (_, i) => (i < 23 ? 100 : 0));
    const seven = recorder();
    drawSpendScreen(seven.g, { x: 0, y: 0, w: 43, h: 25, skew: 0 }, 0, 0, daily, 7, 5000);
    const thirty = recorder();
    drawSpendScreen(thirty.g, { x: 0, y: 0, w: 43, h: 25, skew: 0 }, 0, 0, daily, 30, 5000);
    const fill = (rs: { c: string }[]): number => rs.filter((r) => r.c === "#16486f").length;
    expect(fill(thirty.rects)).toBeGreaterThan(fill(seven.rects));
    const none = recorder();
    drawSpendScreen(none.g, { x: 0, y: 0, w: 43, h: 25, skew: 0 }, 0, 0, undefined, 7, 0);
    expect(none.rects.some((r) => r.c === "#6f9fc8")).toBe(true);
    expect(none.rects.some((r) => r.c === "#8fe6ff")).toBe(false);
  });
  it("draws the score digits and a bar sized to the score", () => {
    const { g, rects } = recorder();
    drawBoardScore(g, area, 0, 0, 50);
    const bar = rects.filter((r) => r.h === 2);
    expect(bar.filter((r) => r.c === scoreColour(50))).toHaveLength(5);
    expect(rects.some((r) => r.c === "#1d4f91")).toBe(true);
  });
  it("draws counts on the first three notes, red for needs-you", () => {
    const { g, rects } = recorder();
    drawNoteCounts(g, [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 10 }], 0, 0, { triage: 1, queue: 2, needs: 3 });
    expect(rects.some((r) => r.c === "#b3261e")).toBe(true);
    const quiet = recorder();
    drawNoteCounts(quiet.g, [{ x: 10, y: 10 }], 0, 0, { triage: 0, queue: 0, needs: 0 });
    expect(quiet.rects.length).toBeGreaterThan(0);
    const none = recorder();
    drawNoteCounts(none.g, [], 0, 0, { triage: 1, queue: 1, needs: 1 });
    expect(none.rects).toEqual([]);
  });
});
