// Hover, tooltip and click behaviour of the office (26.1). `runClick` is the pure part (effects are injected,
// so it is unit-tested without a DOM); `attachInteractions` wires it to the canvas, the tooltip and the popover.

import type { OfficeSnapshot } from "../../../core/domain/office";
import { attachCameraControls } from "./controls";
import type { HitTarget } from "./hit";
import { createPanels, noActions, type PanelActions } from "./panelView";
import type { PanelId } from "./panels";
import { arcadeScoreLine, spendQuip } from "./panels";
import { createPopover, type Popover, type PopoverSpec } from "./popover";
import type { Camera, OfficeRenderer, Picked } from "./renderer";
import { nextLight, quip, type LightMode, type ToyState } from "./toys";

/** Effects a click can have; the scene injects the real ones, tests inject fakes. */
export interface ClickEffects {
  toys: ToyState;
  now: number;
  snap: OfficeSnapshot;
  /** Focus a terminal session's tile. */
  focusSession(id: string): void;
  startMatch(table: number): boolean;
  openPopover(spec: PopoverSpec): void;
  /** Opens one of the live-data panels (26.2). */
  openPanel(id: PanelId, anchor: { sx: number; sy: number }, key: string): void;
  /** Sessions that ended today, when ccData has the count. */
  closedToday?: number;
  /** Today's spend in USD, when ccData has it. */
  spendToday?: number;
  /** Evening lighting is currently shown (theme or switch). */
  dark: boolean;
  light: LightMode | undefined;
  setLight(mode: LightMode): void;
}

const hashStr = (s: string): number => {
  let h = 0;
  for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
};

/** What a click on `p` does. Returns a short tag for the action taken (tests, logs). */
export function runClick(p: Picked, fx: ClickEffects): string {
  const t = p.target;
  const anchor = { sx: (p.bounds.x0 + p.bounds.x1) / 2, sy: p.bounds.y0 };
  const say = (title: string, ...lines: string[]): void => fx.openPopover({ anchor, key: t.id, title, lines });
  if (t.kind === "character") {
    if (t.ref) {
      fx.focusSession(t.ref);
      return "focus";
    }
    if (t.type === "boss") {
      fx.openPanel("boss", anchor, t.id);
      return "boss";
    }
    say("Visitor", "Just passing through for a game.");
    return "info";
  }
  switch (t.type) {
    case "lightSwitch":
      fx.setLight(nextLight(fx.dark, fx.light));
      return "light";
    case "plant":
      fx.toys.start(t.id, fx.now);
      return "rustle";
    case "desk":
      fx.toys.toggleLamp(t.id);
      return "lamp";
    case "crt":
      fx.toys.toggleCrt(t.id);
      return "crt";
    case "pingPong": {
      const ok = t.table !== undefined && fx.startMatch(t.table);
      if (!ok) say("Ping-pong", "This table is busy.");
      return ok ? "match" : "busy";
    }
    case "arcade":
      say("High score", arcadeScoreLine(fx.closedToday, fx.snap.boss.papers), "Insert coin to play.");
      return "arcade";
    case "vending":
    case "coffeeMachine": {
      fx.toys.start(t.id, fx.now);
      const n = hashStr(t.id) + Math.floor(fx.now / 1000);
      const money = spendQuip(fx.spendToday);
      say(t.label, quip(t.type, n), ...(money && n % 3 === 0 ? [money] : []));
      return "snack";
    }
    case "bossDesk":
      fx.openPanel("boss", anchor, t.id);
      return "boss";
    case "server":
      fx.openPanel("system", anchor, t.id);
      return "system";
    case "whiteboard":
    case "bookshelf":
      fx.openPanel("brain", anchor, t.id);
      return "brain";
    case "tv":
      fx.openPanel("spend", anchor, t.id);
      return "spend";
    case "corkBoard":
      fx.openPanel("queue", anchor, t.id);
      return "queue";
    case "reception":
      fx.openPanel("door", anchor, t.id);
      return "door";
    default:
      return "none";
  }
}

export interface InteractOptions {
  canvas: HTMLCanvasElement;
  renderer: OfficeRenderer;
  /** Positioned element covering the canvas; the tooltip and the popover live in it. */
  layer: HTMLElement;
  toys: ToyState;
  snapshot(): OfficeSnapshot;
  now(): number;
  focusSession(id: string): void;
  startMatch(table: number): boolean;
  /** The ticket a session is working on, when known (tooltip detail). */
  ticketOf?(sessionId: string): string | undefined;
  /** Theme is dark (evening lighting without the switch). */
  dark(): boolean;
  light(): LightMode | undefined;
  setLight(mode: LightMode): void;
  /** Live data and actions for the panels; absent in tests (panels then say the data is off). */
  actions?: PanelActions;
  /** Camera moved by the user (persist it). */
  onSettle?(cam: Camera): void;
}

/** Prop type whose click opens each panel (the boss is a character). */
const PANEL_PROP: Partial<Record<PanelId, string>> = { boss: "boss", system: "server", brain: "whiteboard", spend: "tv", queue: "corkBoard", door: "reception" };

export interface Interactions {
  /** Per frame: follows the camera (popover) and re-picks under a still pointer (tooltip, outline). */
  frame(): void;
  hoverAt(x: number, y: number): void;
  clickAt(x: number, y: number): void;
  /** Clicks the first drawn target of a prop type; false when none is on screen (preview, tests). */
  activate(type: string): boolean;
  /** Opens a live-data panel directly (preview). */
  openPanel(id: PanelId): boolean;
  popover: Popover;
  dispose(): void;
}

export function attachInteractions(o: InteractOptions): Interactions {
  const { canvas, renderer, layer } = o;
  const ratio = (): number => (canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1);
  const offset = (): { x: number; y: number } => {
    const c = canvas.getBoundingClientRect(), l = layer.getBoundingClientRect();
    return { x: c.left - l.left, y: c.top - l.top };
  };
  const popover = createPopover(layer, {
    toScreen: (sx, sy) => {
      const p = renderer.toCss(sx, sy), off = offset();
      return { x: p.x + off.x, y: p.y + off.y };
    },
    view: () => ({ x: 0, y: 0, w: layer.clientWidth, h: layer.clientHeight }),
  });
  const actions = o.actions ?? noActions;
  const panels = createPanels(popover, actions, () => o.snapshot().boss.papers);
  const tip = document.createElement("div");
  tip.className = "kh-backdrop-tip";
  tip.hidden = true;
  layer.appendChild(tip);

  let pointer: { x: number; y: number } | undefined;
  let hovered: string | undefined;

  const describe = (t: HitTarget): string[] => {
    const extra = t.ref ? o.ticketOf?.(t.ref) : undefined;
    return [t.label, ...(t.detail ? [extra ? `${t.detail} · ${extra}` : t.detail] : [])];
  };
  const pickAt = (x: number, y: number): Picked | undefined => renderer.pick(x * ratio(), y * ratio());
  const refresh = (): void => {
    const p = pointer ? pickAt(pointer.x, pointer.y) : undefined;
    const id = p?.target.id;
    if (id !== hovered) {
      hovered = id;
      renderer.setHover(id);
      canvas.classList.toggle("is-hover", id !== undefined);
    }
    if (!p || !pointer || popover.isOpen() && popover.key() === id) {
      tip.hidden = true;
      return;
    }
    const [title, sub] = describe(p.target);
    tip.replaceChildren();
    const a = document.createElement("div");
    a.className = "kh-backdrop-tip-title";
    a.textContent = title ?? "";
    tip.appendChild(a);
    if (sub) {
      const b = document.createElement("div");
      b.className = "kh-backdrop-tip-sub";
      b.textContent = sub;
      tip.appendChild(b);
    }
    tip.hidden = false;
    const off = offset();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const left = Math.min(Math.max(4, pointer.x + off.x + 12), Math.max(4, layer.clientWidth - w - 4));
    const top = Math.min(Math.max(4, pointer.y + off.y + 16), Math.max(4, layer.clientHeight - h - 4));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };

  const effects = (): ClickEffects => ({
    toys: o.toys,
    now: o.now(),
    snap: o.snapshot(),
    focusSession: o.focusSession,
    startMatch: o.startMatch,
    openPopover: (s) => popover.open(s),
    openPanel: (id, anchor, key) => panels.open(id, anchor, key),
    closedToday: actions.data().sessionsClosedToday,
    spendToday: actions.data().spend?.today,
    dark: o.dark(),
    light: o.light(),
    setLight: o.setLight,
  });
  const clickAt = (x: number, y: number): void => {
    pointer = { x, y };
    const p = pickAt(x, y);
    if (p) runClick(p, effects());
    refresh();
  };
  const hoverAt = (x: number, y: number): void => {
    pointer = { x, y };
    refresh();
  };

  const detach = attachCameraControls(canvas, renderer, o.onSettle, {
    onClick: clickAt,
    onHover: (pos) => {
      pointer = pos;
      refresh();
    },
  });

  return {
    frame() {
      popover.reposition();
      refresh();
    },
    hoverAt,
    clickAt,
    activate(type) {
      const p = renderer.find(type);
      if (!p) return false;
      runClick(p, effects());
      return true;
    },
    openPanel(id) {
      const type = PANEL_PROP[id];
      const p = type ? renderer.find(type) : undefined;
      if (!p) return false;
      runClick(p, effects());
      return true;
    },
    popover,
    dispose() {
      detach();
      popover.dispose();
      tip.remove();
    },
  };
}
