// Click vs drag (pure). A press that stays within CLICK_SLOP CSS px of where it started is a click; once it
// leaves that radius it is a pan, and stays one even if the pointer comes back.

export const CLICK_SLOP = 5;

export interface Press {
  /** Feeds a pointer position (CSS px); returns true on the move that turns the press into a drag. */
  move(x: number, y: number): boolean;
  readonly dragging: boolean;
  /** Total travel from the press point. */
  offset(x: number, y: number): { dx: number; dy: number };
}

export function startPress(x0: number, y0: number, slop = CLICK_SLOP): Press {
  let dragging = false;
  return {
    get dragging() {
      return dragging;
    },
    move(x, y) {
      if (dragging) return false;
      if (Math.hypot(x - x0, y - y0) < slop) return false;
      dragging = true;
      return true;
    },
    offset: (x, y) => ({ dx: x - x0, dy: y - y0 }),
  };
}
