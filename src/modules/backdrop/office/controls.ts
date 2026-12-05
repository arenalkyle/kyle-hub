import { ROOM_H, ROOM_W, type Camera, type OfficeRenderer } from "./renderer";

/**
 * Drag to pan, wheel to zoom, double-click to reset. Pointer positions are scaled by the
 * canvas's backing-store ratio, so a drag moves the room exactly under the cursor.
 * `onSettle` fires after a drag or zoom ends (for persisting the camera).
 */
export function attachCameraControls(
  canvas: HTMLCanvasElement,
  renderer: OfficeRenderer,
  onSettle: (cam: Camera) => void = () => undefined,
): () => void {
  const ratio = (): number => (canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1);
  let drag: { id: number; x: number; y: number } | undefined;

  const down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("is-dragging");
    e.preventDefault();
  };
  const move = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const r = ratio();
    renderer.panBy((e.clientX - drag.x) * r, (e.clientY - drag.y) * r);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  const up = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = undefined;
    canvas.classList.remove("is-dragging");
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    onSettle(renderer.camera());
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

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", reset);
  return () => {
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("dblclick", reset);
  };
}
