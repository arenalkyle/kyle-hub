import { describe, expect, it } from "vitest";
import { ChatScrollModel } from "../src/chat-scroll";

describe("ChatScrollModel", () => {
  it("sits at the bottom until scrolled", () => {
    const m = new ChatScrollModel(() => 10);
    const t = m.thumb();
    expect(t.offset + t.size).toBeCloseTo(1);
  });
  it("moves the thumb up as reports go up, never below the bottom", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(15);
    const t = m.thumb();
    expect(t.offset).toBeGreaterThan(0);
    expect(t.offset + t.size).toBeLessThan(1);
    m.moved(-100);
    expect(m.up).toBe(0);
  });
  it("pins the top when up-reports stop moving the screen", () => {
    const m = new ChatScrollModel(() => 10);
    m.moved(30);
    m.stuck(1, 5);
    expect(m.top).toBe(25);
    expect(m.thumb().offset).toBe(0);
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
