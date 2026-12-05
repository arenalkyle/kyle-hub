import { describe, expect, it } from "vitest";
import { attachCameraControls } from "./controls";
import type { OfficeRenderer } from "./renderer";

/** A canvas stand-in on Node's EventTarget: capture throws, as it can under X11. */
function setup() {
  const win = new EventTarget();
  const canvas = Object.assign(new EventTarget(), {
    width: 1000, height: 600, clientWidth: 1000, clientHeight: 600,
    ownerDocument: { defaultView: win },
    classList: { add: () => undefined, remove: () => undefined },
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => {
      throw new Error("InvalidPointerId");
    },
    hasPointerCapture: () => false,
    releasePointerCapture: () => undefined,
  });
  const pans: [number, number][] = [];
  const clicks: [number, number][] = [];
  const renderer = { panBy: (dx: number, dy: number) => pans.push([dx, dy]), camera: () => ({ cx: 0, cy: 0, zoom: 0 }) } as unknown as OfficeRenderer;
  attachCameraControls(canvas as unknown as HTMLCanvasElement, renderer, () => undefined, { onClick: (x, y) => clicks.push([x, y]) });
  const ev = (type: string, x: number, y: number, pointerId = 1, pointerType = "mouse"): Event =>
    Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId, pointerType, button: 0, buttons: 1 });
  /** Dispatches on the canvas and lets it "bubble" to the window, like the DOM does. */
  const onCanvas = (e: Event): void => {
    canvas.dispatchEvent(e);
    win.dispatchEvent(e);
  };
  return { canvas, win, pans, clicks, ev, onCanvas };
}

describe("camera drag", () => {
  it("pans even when pointer capture fails and the moves are only heard on the window", () => {
    const t = setup();
    t.onCanvas(t.ev("pointerdown", 100, 100));
    for (let i = 1; i <= 5; i++) t.win.dispatchEvent(t.ev("pointermove", 100 + i * 10, 100));
    t.win.dispatchEvent(t.ev("pointerup", 150, 100));
    const total = t.pans.reduce((n, [dx]) => n + dx, 0);
    expect(total).toBe(50); // the room follows the cursor from the press point
    expect(t.clicks).toHaveLength(0);
  });

  it("does not pan twice when the same move reaches the canvas and the window", () => {
    const t = setup();
    t.onCanvas(t.ev("pointerdown", 0, 0));
    t.onCanvas(t.ev("pointermove", 20, 0));
    t.onCanvas(t.ev("pointermove", 40, 0));
    expect(t.pans.reduce((n, [dx]) => n + dx, 0)).toBe(40); // 80 if each move were handled twice
  });

  it("accepts mouse moves whose pointer id differs from the press (X11)", () => {
    const t = setup();
    t.onCanvas(t.ev("pointerdown", 0, 0, 1));
    t.onCanvas(t.ev("pointermove", 20, 0, 7));
    t.onCanvas(t.ev("pointermove", 50, 0, 7));
    expect(t.pans.length).toBeGreaterThan(0);
  });

  it("pans when the press is a mouse but the moves come as a pen with another id (WSLg)", () => {
    const t = setup();
    t.onCanvas(t.ev("pointerdown", 643, 379, 1, "mouse"));
    for (let i = 1; i <= 6; i++) t.onCanvas(t.ev("pointermove", 643 + i * 30, 379 + i * 25, 4, "pen"));
    t.onCanvas(t.ev("pointerup", 823, 529, 1, "mouse"));
    expect(t.pans.reduce((n, [dx]) => n + dx, 0)).toBe(180);
    expect(t.clicks).toHaveLength(0);
  });

  it("a press that does not move is still a click", () => {
    const t = setup();
    t.onCanvas(t.ev("pointerdown", 30, 40));
    t.onCanvas(t.ev("pointerup", 31, 40));
    expect(t.clicks).toEqual([[31, 40]]);
    expect(t.pans).toHaveLength(0);
  });

  it("blocks the browser's own gesture on a press (text selection / native drag)", () => {
    const t = setup();
    const md = t.ev("mousedown", 0, 0);
    t.canvas.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);
  });
});
