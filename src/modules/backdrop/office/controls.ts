import { startPress, type Press } from "./press";
import { ROOM_H, ROOM_W, type Camera, type OfficeRenderer } from "./renderer";

/** Pointer callbacks; positions are CSS px relative to the canvas's top-left. */
export interface CanvasPointer {
  /** A press that moved less than 5 CSS px. */
  onClick?(x: number, y: number): void;
  /** Pointer over the canvas with no button down; undefined when it leaves (or a pan starts). */
  onHover?(pos: { x: number; y: number } | undefined): void;
}

/**
 * Drag to pan (a press moving under 5 CSS px is a click instead), wheel to zoom, double-click to reset. Pointer positions are scaled by the
 * canvas's backing-store ratio, so a drag moves the room exactly under the cursor.
 * `onSettle` fires after a drag or zoom ends (for persisting the camera).
 */
export function attachCameraControls(
  canvas: HTMLCanvasElement,
  renderer: OfficeRenderer,
  onSettle: (cam: Camera) => void = () => undefined,
  pointer: CanvasPointer = {},
): () => void {
  const ratio = (): number => (canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1);
  let drag: { id: number; x: number; y: number; press: Press } | undefined;
  const local = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, press: startPress(e.clientX, e.clientY) };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // capture can fail (e.g. some X11 setups); the window listeners below still follow the drag
    }
    e.preventDefault();
  };
  // Moves and releases are followed on the window as well as the canvas: without capture the pointer leaves the
  // canvas (or lands on an overlay) mid-drag and the canvas alone would never see the rest of the drag.
  /** The same event reaches the canvas and then the window: handle each once. */
  let seen: Event | undefined;
  const once = (e: Event): boolean => {
    if (e === seen) return false;
    seen = e;
    return true;
  };
  /**
   * Mouse and pen are one cursor whatever id they report. WSLg (Linux Obsidian on Windows) sends the press and release
   * as a mouse (id 1) but every move as a pen (id 4 or 5); matching on the id dropped all the moves, so a drag never
   * panned and the release counted as a click. Only touch keeps strict ids (several fingers are several pointers).
   */
  const samePointer = (e: PointerEvent): boolean => !!drag && (e.pointerId === drag.id || e.pointerType !== "touch");
  const move = (e: PointerEvent): void => {
    if (!once(e)) return;
    if (!drag) {
      if (e.currentTarget === canvas) pointer.onHover?.(local(e));
      return;
    }
    if (!samePointer(e)) return;
    if (!drag.press.dragging) {
      if (!drag.press.move(e.clientX, e.clientY)) return;
      canvas.classList.add("is-dragging");
      pointer.onHover?.(undefined);
    }
    const r = ratio();
    renderer.panBy((e.clientX - drag.x) * r, (e.clientY - drag.y) * r);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  function up(e: PointerEvent): void {
    if (!once(e)) return;
    if (!drag || !samePointer(e)) return;
    const wasDrag = drag.press.dragging;
    drag = undefined;
    canvas.classList.remove("is-dragging");
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      // nothing captured
    }
    if (wasDrag) onSettle(renderer.camera());
    else if (e.type === "pointerup" && e.currentTarget === canvas) pointer.onClick?.(local(e).x, local(e).y);
  }
  /** A cancel mid-drag (the browser took the gesture over) ends the pan but keeps where it got to. */
  const cancel = (e: PointerEvent): void => up(e);
  // Stop the browser starting its own gesture (text selection, a native drag of an ancestor) on a press: on Linux
  // that cancels the pointer stream a few pixels in, so the pan never starts.
  const noNative = (e: Event): void => e.preventDefault();
  const leave = (): void => {
    if (!drag) pointer.onHover?.(undefined);
  };
  let wheelAcc = 0;
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    // trackpads send many small deltas: step once per ~100 px of scroll
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) < 100 && Math.abs(e.deltaY) < 100) return;
    const rect = canvas.getBoundingClientRect();
    const r = ratio();
    renderer.zoomAt(wheelAcc < 0 ? 1 : -1, (e.clientX - rect.left) * r, (e.clientY - rect.top) * r);
    wheelAcc = 0;
    onSettle(renderer.camera());
  };
  const reset = (): void => {
    renderer.setCamera({ cx: ROOM_W / 2, cy: ROOM_H / 2, zoom: 0 });
    onSettle(renderer.camera());
  };

  const win = canvas.ownerDocument.defaultView ?? window;
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  win.addEventListener("pointermove", move);
  win.addEventListener("pointerup", up);
  canvas.addEventListener("mousedown", noNative);
  canvas.addEventListener("dragstart", noNative);
  canvas.addEventListener("selectstart", noNative);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", reset);
  return () => {
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", cancel);
    win.removeEventListener("pointermove", move);
    win.removeEventListener("pointerup", up);
    canvas.removeEventListener("mousedown", noNative);
    canvas.removeEventListener("dragstart", noNative);
    canvas.removeEventListener("selectstart", noNative);
    canvas.removeEventListener("pointerleave", leave);
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("dblclick", reset);
  };
}
