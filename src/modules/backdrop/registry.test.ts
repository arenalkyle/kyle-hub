import { describe, expect, it } from "vitest";
import type { BackdropScene } from "../../core";
import { createBackdropRegistry } from "./registry";

const scene = (id: string, available = true): BackdropScene => ({ id, label: id, available: () => available, mount: () => ({ dispose: () => undefined }) });

function setup(stored: string, all: BackdropScene[]) {
  const writes: string[] = [];
  const reg = createBackdropRegistry({
    all,
    choice: () => stored,
    store: async (id) => {
      writes.push(id);
      stored = id;
    },
  });
  return { reg, writes, current: () => stored };
}

describe("createBackdropRegistry", () => {
  it("lists only available scenes", () => {
    const { reg } = setup("a", [scene("a"), scene("b", false), scene("c")]);
    expect(reg.scenes().map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("selected() returns the stored choice when it is available", () => {
    const { reg } = setup("c", [scene("a"), scene("c")]);
    expect(reg.selected()).toBe("c");
  });

  it("selected() falls back to the first available scene", () => {
    const { reg } = setup("brain", [scene("brain", false), scene("office")]);
    expect(reg.selected()).toBe("office");
    const { reg: unknown } = setup("nope", [scene("a"), scene("b")]);
    expect(unknown.selected()).toBe("a");
  });

  it("selected() is empty when nothing is available", () => {
    const { reg } = setup("a", [scene("a", false)]);
    expect(reg.selected()).toBe("");
  });

  it("select() stores the id and notifies listeners", async () => {
    const { reg, writes, current } = setup("a", [scene("a"), scene("b")]);
    let calls = 0;
    reg.onChange(() => calls++);
    await reg.select("b");
    expect(writes).toEqual(["b"]);
    expect(current()).toBe("b");
    expect(reg.selected()).toBe("b");
    expect(calls).toBe(1);
  });

  it("select() ignores unknown, unavailable and already selected ids", async () => {
    const { reg, writes } = setup("a", [scene("a"), scene("b", false)]);
    let calls = 0;
    reg.onChange(() => calls++);
    await reg.select("missing");
    await reg.select("b");
    await reg.select("a");
    expect(writes).toEqual([]);
    expect(calls).toBe(0);
  });

  it("cycle() walks the available scenes in order and wraps, skipping unavailable ones", async () => {
    const { reg, current } = setup("a", [scene("a"), scene("b", false), scene("c")]);
    await reg.cycle();
    expect(current()).toBe("c");
    await reg.cycle();
    expect(current()).toBe("a");
  });

  it("cycle() does nothing when no scene is available", async () => {
    const { reg, writes } = setup("a", [scene("a", false)]);
    await reg.cycle();
    expect(writes).toEqual([]);
  });

  it("onChange() returns an unsubscribe function", async () => {
    const { reg } = setup("a", [scene("a"), scene("b")]);
    let calls = 0;
    const off = reg.onChange(() => calls++);
    off();
    await reg.select("b");
    expect(calls).toBe(0);
  });

  it("notify() fires listeners without a store write", () => {
    const { reg, writes } = setup("a", [scene("a")]);
    let calls = 0;
    reg.onChange(() => calls++);
    reg.notify();
    expect(calls).toBe(1);
    expect(writes).toEqual([]);
  });
});
