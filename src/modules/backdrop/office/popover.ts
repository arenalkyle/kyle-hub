// DOM popover for the office (kh-backdrop-popover). One at a time, anchored to a point of the room (base
// pixels), following the camera, clamped to the view. 26.2 reuses `open` with a `render` function.

export interface Size {
  w: number;
  h: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Placement {
  left: number;
  top: number;
  /** Where it sits relative to the anchor. */
  side: "above" | "below";
  /** Anchor x relative to the popover's left edge (for the pointer arrow), clamped inside it. */
  arrowX: number;
}

/**
 * Pure placement: centred above the anchor with `gap`, flipped below when there is no room above, then clamped
 * into `view` with `margin`. The anchor is in the same (CSS px) space as the view.
 */
export function placePopover(anchor: { x: number; y: number }, size: Size, view: Box, gap = 10, margin = 8): Placement {
  const minX = view.x + margin, maxX = view.x + view.w - margin - size.w;
  const minY = view.y + margin, maxY = view.y + view.h - margin - size.h;
  let side: Placement["side"] = "above";
  let top = anchor.y - gap - size.h;
  if (top < minY) {
    side = "below";
    top = anchor.y + gap;
  }
  const clampTo = (v: number, lo: number, hi: number): number => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));
  const left = clampTo(anchor.x - size.w / 2, minX, maxX);
  top = clampTo(top, minY, maxY);
  return { left, top, side, arrowX: clampTo(anchor.x - left, 10, Math.max(10, size.w - 10)) };
}

/** True when a camera move carried the anchor further than `limit` CSS px from where the popover opened. */
export const movedFar = (from: { x: number; y: number }, now: { x: number; y: number }, limit = 240): boolean =>
  Math.hypot(now.x - from.x, now.y - from.y) > limit;

export interface PopoverSpec {
  /** Anchor in base (room) pixels. */
  anchor: { sx: number; sy: number };
  /** Lets callers tell popovers apart (`key()`). */
  key?: string;
  title?: string;
  lines?: readonly string[];
  /** Custom body (26.2: sparklines, buttons). Runs once, after the title and lines. */
  render?: (body: HTMLElement) => void;
  /** Ready-made content element, appended after the title and lines. */
  content?: HTMLElement;
  /** Runs once when the popover closes (unsubscribe live updates). */
  onClose?: () => void;
}

export interface PopoverHost {
  /** Room (base) pixels to CSS px relative to `view()`'s origin. */
  toScreen(sx: number, sy: number): { x: number; y: number };
  /** The visible area, in the same CSS space as `toScreen`. */
  view(): Box;
}

export interface Popover {
  open(spec: PopoverSpec): void;
  close(): void;
  isOpen(): boolean;
  key(): string | undefined;
  /** Call every frame: follows the camera, closes when the anchor was panned far away. */
  reposition(): void;
  dispose(): void;
}

const div = (parent: HTMLElement, cls: string, text?: string): HTMLElement => {
  const d = document.createElement("div");
  d.className = cls;
  if (text !== undefined) d.textContent = text;
  parent.appendChild(d);
  return d;
};

/** `parent` must be a positioned element covering the view; the popover is appended to it. */
export function createPopover(parent: HTMLElement, host: PopoverHost): Popover {
  let el: HTMLElement | undefined;
  let spec: PopoverSpec | undefined;
  let origin: { x: number; y: number } | undefined;

  const close = (): void => {
    const done = spec?.onClose;
    el?.remove();
    el = undefined;
    spec = undefined;
    origin = undefined;
    done?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && el) {
      close();
      e.stopPropagation();
    }
  };
  const onDown = (e: PointerEvent): void => {
    if (el && e.target instanceof Node && !el.contains(e.target)) close();
  };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onDown, true);

  const reposition = (): void => {
    if (!el || !spec) return;
    const a = host.toScreen(spec.anchor.sx, spec.anchor.sy);
    origin ??= a;
    if (movedFar(origin, a)) return close();
    const p = placePopover(a, { w: el.offsetWidth, h: el.offsetHeight }, host.view());
    el.style.left = `${Math.round(p.left)}px`;
    el.style.top = `${Math.round(p.top)}px`;
    el.dataset.side = p.side;
    el.style.setProperty("--kh-backdrop-arrow-x", `${Math.round(p.arrowX)}px`);
  };

  return {
    open(next) {
      close();
      spec = next;
      el = div(parent, "kh-backdrop-popover");
      if (next.title) div(el, "kh-backdrop-popover-title", next.title);
      for (const l of next.lines ?? []) div(el, "kh-backdrop-popover-line", l);
      if (next.content) el.appendChild(next.content);
      if (next.render) next.render(div(el, "kh-backdrop-popover-body"));
      reposition();
    },
    close,
    isOpen: () => el !== undefined,
    key: () => spec?.key,
    reposition,
    dispose() {
      close();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    },
  };
}
