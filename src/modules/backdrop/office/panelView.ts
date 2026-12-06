import type { CcSnapshot } from "../../../core/domain/ccData";
import { sparklinePath } from "../../../core/domain/spark";
import { bossPanel, brainPanel, doorNext, doorPanel, doorStart, queuePanel, spendPanel, systemPanel, type DoorAction, type DoorState, type PanelId, type PanelModel } from "./panels";
import type { Popover } from "./popover";

// DOM side of the live-data popovers (26.2). Content comes from the pure builders in panels.ts; this file renders
// it, keeps it live while the popover is open (ccData `subscribe`) and runs the button actions.

/** What the panels need from the outside; the scene wires these to hub services, the preview to fakes. */
export interface PanelActions {
  data(): CcSnapshot;
  subscribe(cb: () => void): () => void;
  runRetro(): void;
  openInsights(): void;
  openNote(path: string): void;
  openTickets(): void;
  canStartSession(): boolean;
  /** Head of the launch queue when the launcher is available. */
  nextTicket(): string | undefined;
  startSession(): Promise<{ ok: true; message?: string } | { ok: false; message: string }>;
  launchTicket(id: string): Promise<{ ok: true; message?: string } | { ok: false; message: string }>;
}

/** No services at all: every panel says its data is off. */
export const noActions: PanelActions = {
  data: () => ({ at: 0 }),
  subscribe: () => () => undefined,
  runRetro: () => undefined,
  openInsights: () => undefined,
  openNote: () => undefined,
  openTickets: () => undefined,
  canStartSession: () => false,
  nextTicket: () => undefined,
  startSession: () => Promise.resolve({ ok: false, message: "No terminal available." }),
  launchTicket: () => Promise.resolve({ ok: false, message: "No launcher available." }),
};

const el = (parent: HTMLElement, tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
};

function spark(parent: HTMLElement, series: readonly number[]): void {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 200 28");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "kh-backdrop-panel-spark");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", sparklinePath(series, 200, 28));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "var(--interactive-accent)");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("vector-effect", "non-scaling-stroke");
  svg.appendChild(path);
  parent.appendChild(svg);
}

/** Renders a panel model into `body`; `onButton` gets the clicked button's id. */
export function renderPanel(body: HTMLElement, m: PanelModel, onButton: (id: string) => void): void {
  body.replaceChildren();
  m.notes.forEach((n, i) => el(body, "div", `kh-backdrop-panel-note${i === 0 && m.tone ? ` is-${m.tone}` : ""}`, n));
  for (const r of m.rows) {
    const row = el(body, "div", "kh-backdrop-panel-row");
    const head = el(row, "div", "kh-backdrop-panel-head");
    el(head, "span", "kh-backdrop-panel-label", r.label);
    if (r.value !== undefined) el(head, "span", "kh-backdrop-panel-value", r.value);
    if (r.bar !== undefined) {
      const bar = el(row, "div", "kh-backdrop-panel-bar");
      const fill = el(bar, "i", "kh-backdrop-panel-fill");
      fill.style.width = `${Math.max(0, Math.min(100, r.bar))}%`;
    }
    if (r.series && r.series.length > 1) spark(row, r.series);
    if (r.sub) el(row, "div", "kh-backdrop-panel-sub", r.sub);
  }
  if (m.buttons.length > 0) {
    const bar = el(body, "div", "kh-backdrop-panel-buttons");
    for (const b of m.buttons) {
      const btn = el(bar, "button", `kh-backdrop-panel-btn${b.primary ? " is-primary" : ""}`, b.text) as HTMLButtonElement;
      btn.type = "button";
      btn.disabled = b.disabled === true;
      btn.dataset.panelButton = b.id;
      btn.addEventListener("click", () => onButton(b.id));
    }
  }
}

export interface Panels {
  open(id: PanelId, anchor: { sx: number; sy: number }, key: string): void;
}

/** Opens panels in `popover`. Each stays live while open and rebuilds only when its content changed (so buttons survive 2 s sensor ticks). */
export function createPanels(popover: Popover, a: PanelActions, papers: () => number, now: () => number = Date.now): Panels {
  return {
    open(id, anchor, key) {
      let door: DoorState = doorStart;
      let off: (() => void) | undefined;
      let redraw = (): void => undefined;
      const model = (): PanelModel => {
        const d = a.data();
        switch (id) {
          case "system": return systemPanel(d);
          case "brain": return brainPanel(d);
          case "spend": return spendPanel(d);
          case "queue": return queuePanel(d);
          case "boss": return bossPanel(d, papers(), now());
          case "door": return doorPanel(door, { canStartSession: a.canStartSession(), ...(a.nextTicket() ? { nextTicket: a.nextTicket() as string } : {}) });
        }
      };
      const dispatch = (act: DoorAction): void => {
        door = doorNext(door, act);
        redraw();
      };
      const press = (btn: string): void => {
        switch (btn) {
          case "tickets": a.openTickets(); popover.close(); return;
          case "retro-run": a.runRetro(); return;
          case "insights": a.openInsights(); popover.close(); return;
          case "retro-note": {
            const path = a.data().retro?.lastNote;
            if (path) a.openNote(path);
            return;
          }
          case "door-session": return dispatch({ type: "begin", choice: "session" });
          case "door-ticket": return dispatch({ type: "begin", choice: "ticket" });
          case "door-cancel": return dispatch({ type: "cancel" });
          case "door-yes": {
            const before = door;
            dispatch({ type: "yes" });
            if (door === before) return;
            const next = a.nextTicket();
            const run = before.choice === "ticket" && next ? a.launchTicket(next) : a.startSession();
            void run.then((r) => dispatch(r.ok ? { type: "ok", ...(r.message ? { message: r.message } : {}) } : { type: "fail", message: r.message }), (e: unknown) => dispatch({ type: "fail", message: e instanceof Error ? e.message : String(e) }));
            return;
          }
        }
      };
      popover.open({
        anchor,
        key,
        title: model().title,
        render(body) {
          let last = "";
          redraw = () => {
            const m = model();
            const sig = JSON.stringify(m);
            if (sig === last) return;
            last = sig;
            renderPanel(body, m, press);
          };
          redraw();
          off = a.subscribe(redraw);
        },
        onClose: () => off?.(),
      });
    },
  };
}
