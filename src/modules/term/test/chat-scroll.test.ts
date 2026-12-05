import { describe, expect, it } from "vitest";
import { ChatScrollModel, screenShift } from "../src/chat-scroll";
import { blockRows, entryBlocks, TranscriptBlocks } from "../src/transcript-lines";

describe("ChatScrollModel", () => {
  it("sits at the bottom until scrolled", () => {
    const m = new ChatScrollModel(() => 10);
    const t = m.thumb();
    expect(t.offset + t.size).toBeCloseTo(1);
  });
  it("moves the thumb up as reports go up, never below the bottom", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(5);
    expect(m.up).toBe(15);
    const t = m.thumb();
    expect(t.offset).toBeGreaterThan(0);
    expect(t.offset + t.size).toBeLessThan(1);
    m.moved(-100);
    expect(m.up).toBe(0);
  });
  it("sizes the thumb from the transcript hint: a long chat gets a small thumb", () => {
    const m = new ChatScrollModel(() => 10);
    m.setHint(210);
    expect(m.max()).toBe(200);
    expect(m.thumb().size).toBeCloseTo(10 / 210, 3);
    const short = new ChatScrollModel(() => 10);
    short.setHint(8);
    expect(short.thumb().size).toBe(1);
  });
  it("reaches the top of the hinted history at the top of the track", () => {
    const m = new ChatScrollModel(() => 10);
    m.setHint(310);
    m.moved(100);
    expect(m.up).toBe(300);
    expect(m.thumb().offset).toBe(0);
  });
  it("learns the real rows per report from measured screen moves", () => {
    const m = new ChatScrollModel(() => 20);
    m.moved(2);
    m.measured(2, 10);
    expect(m.up).toBe(10);
    expect(m.linesPerReport).toBe(4);
  });
  it("pins the top when up-reports stop moving the screen and calibrates the hint", () => {
    const m = new ChatScrollModel(() => 10);
    m.setHint(110);
    m.moved(20);
    m.stuck(1, 5);
    expect(m.top).toBe(45);
    expect(m.thumb().offset).toBe(0);
    m.reset();
    expect(m.max()).toBeCloseTo(45);
  });
  it("forgets the top when scrolling past it or after a prompt", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(20);
    m.stuck(1, 0);
    m.moved(5);
    expect(m.top).toBeUndefined();
    m.reset();
    expect(m.up).toBe(0);
  });
  it("down-reports that do nothing mean the bottom", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(8);
    m.stuck(-1, 3);
    expect(m.up).toBe(0);
  });
  it("dragging to the top or bottom asks for the reports to get there", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(40);
    m.stuck(1, 0);
    expect(m.deltaTo(0)).toBe(0);
    expect(m.deltaTo(1)).toBe(-40);
    m.moved(-40);
    expect(m.deltaTo(0)).toBe(40);
  });
});

describe("screenShift", () => {
  const before = ["alpha line", "bravo line", "charlie line", "delta line", "echo line", "> prompt box"];
  it("finds rows scrolled up into history (content moves down)", () => {
    const after = ["new one!", "new two!", "alpha line", "bravo line", "charlie line", "> prompt box"];
    expect(screenShift(before, after)).toBe(2);
  });
  it("finds rows scrolled down (content moves up)", () => {
    const after = ["charlie line", "delta line", "echo line", "fresh line", "fresher line", "> prompt box"];
    expect(screenShift(before, after)).toBe(-2);
  });
  it("gives up when nothing lines up", () => {
    expect(screenShift(before, ["x1xx", "x2xx", "x3xx", "x4xx", "x5xx", "x6xx"])).toBeUndefined();
  });
});

describe("transcript rows", () => {
  it("counts prompts, replies, tool calls and thoughts; skips meta, sub-agents and results", () => {
    const lines = [
      { type: "user", message: { content: "hello" } },
      { type: "user", isMeta: true, message: { content: "injected" } },
      { type: "assistant", message: { content: [{ type: "thinking" }, { type: "text", text: "a\nb" }, { type: "tool_use" }] } },
      { type: "user", message: { content: [{ type: "tool_result" }] } },
      { type: "assistant", isSidechain: true, message: { content: [{ type: "text", text: "sub" }] } },
      { type: "attachment" },
    ];
    const t = new TranscriptBlocks();
    const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
    t.push(text.slice(0, 40));
    t.push(text.slice(40));
    // hello (1+1), thinking 2, a/b (2+1), tool 3
    expect(blockRows(t.blocks, 80)).toBe(10);
  });
  it("wraps long lines at the terminal width", () => {
    expect(blockRows(entryBlocks({ type: "user", message: { content: "x".repeat(100) } }), 52)).toBe(2 + 1);
  });
});
