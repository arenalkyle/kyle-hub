import type { BackdropService, Hub, SceneHandle } from "../../../core";
import { normalizeFps } from "../../../core/domain/fps";
import { OfficeSim, type OfficeSnapshot } from "../../../core/domain/office";
import { createOfficeBridge } from "./bridge";
import { displaysFrom, ledRateFromCpu } from "./displays";
import { attachInteractions } from "./interact";
import type { PanelActions } from "./panelView";
import { CAMERA_VERSION, createOfficeRenderer, type Camera } from "./renderer";
import { getLightOverride, setLightOverride, ToyState } from "./toys";

export interface OfficeMountOptions {
  /** Read live: the backdrop's `office.nameTags` setting. */
  nameTags(): boolean;
  /** Read live: the backdrop's `office.brightness` setting, 0..1. */
  brightness(): number;
}

const emptySnapshot: OfficeSnapshot = { boss: { pose: "type", papers: 0 }, chars: [], matches: [], tick: 0 };

/** What the Command Center can drive on the mounted office (26.1 wires `startMatch`, 26.2 feeds `setLedRate`). */
export interface OfficeHandle extends SceneHandle {
  /** Starts a ping-pong match now (two idle workers, else two visitors); false when the table is busy. */
  startMatch(table?: number): boolean;
  /** Server LED blink-rate multiplier (1 = normal, default calm 0.6). */
  setLedRate(rate: number): void;
}

/** The camera is per machine, not synced with the vault. */
const CAMERA_KEY = "kyle-hub:office-camera";
/** Non-session visitors who use the lounge, games and kitchenette on their own. */
const AMBIENT_VISITORS = 10;
function loadCamera(): Partial<Camera> {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(CAMERA_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return {};
    // another room size or camera model: start from the default view
    return (raw as { ver?: unknown }).ver === CAMERA_VERSION ? (raw as Partial<Camera>) : {};
  } catch {
    return {};
  }
}
function saveCamera(cam: Camera): void {
  try {
    window.localStorage.setItem(CAMERA_KEY, JSON.stringify({ ver: CAMERA_VERSION, ...cam }));
  } catch {
    // storage full or blocked: the camera just is not remembered
  }
}

/** Wall-clock local day key for the paper reset (the sim's own clock is monotonic). */
const dayKey = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const isDark = (): boolean => document.body.classList.contains("theme-dark");

/** Canvas, frame loop and subscriptions; the event-to-sim mapping lives in bridge.ts. */
export function mountOffice(el: HTMLElement, hub: Hub, opts: OfficeMountOptions): OfficeHandle {
  const canvas = el.createEl("canvas", { cls: "kh-backdrop-office" });
  const toys = new ToyState();
  let lastSnap: OfficeSnapshot = emptySnapshot;
  const renderer = createOfficeRenderer(canvas, {
    nameTags: opts.nameTags(),
    dark: isDark(),
    brightness: opts.brightness(),
    light: getLightOverride(),
  }, toys);
  renderer.setCamera(loadCamera());
  // a standing crowd keeps the lounge, games and kitchenette busy with no sessions running
  const sim = new OfficeSim({ dayKey, ambient: AMBIENT_VISITORS });
  const sessions = hub.services.get("sessions");
  const attention = hub.services.get("attention");
  const cc = hub.services.get("ccData");
  const actions: PanelActions = {
    data: () => cc?.snapshot() ?? { at: 0 },
    subscribe: (cb) => cc?.subscribe(cb) ?? (() => undefined),
    runRetro: () => cc?.runRetro(),
    openInsights: () => cc?.openInsights(),
    openNote: (path) => void hub.app.workspace.openLinkText(path, "", "tab"),
    openTickets: () => hub.nav.list().find((i) => i.id === "tickets")?.open(),
    canStartSession: () => hub.services.get("sessions") !== undefined,
    nextTicket: () => (hub.services.get("launcher") ? hub.services.get("tickets")?.queue()[0]?.id : undefined),
    startSession: () => {
      const svc = hub.services.get("sessions");
      if (!svc) return Promise.resolve({ ok: false as const, message: "The terminal module is off." });
      try {
        const info = svc.spawn({ command: "claude" });
        void svc.focus(info.id);
        return Promise.resolve({ ok: true as const, message: `Started ${info.title}.` });
      } catch (e) {
        return Promise.resolve({ ok: false as const, message: e instanceof Error ? e.message : String(e) });
      }
    },
    launchTicket: async (id) => {
      const svc = hub.services.get("launcher");
      if (!svc) return { ok: false, message: "The launcher is off." };
      const r = await svc.launch(id);
      return r.ok ? { ok: true, message: `Launched ${id}.` } : { ok: false, message: r.message };
    },
  };
  const interactions = attachInteractions({
    actions,
    canvas,
    renderer,
    layer: el,
    toys,
    snapshot: () => lastSnap,
    now: () => performance.now(),
    focusSession: (id) => void sessions?.focus(id),
    startMatch: (table) => sim.startMatch(table),
    ticketOf: (id) => attention?.list().find((a) => a.sessionId === id)?.ticketId,
    dark: isDark,
    light: getLightOverride,
    setLight: (mode) => {
      setLightOverride(mode);
      renderer.setOptions({ light: mode });
    },
    onSettle: saveCamera,
  });
  // Live displays and server LED speed follow ccData; cheap, only on publish.
  const applyData = (): void => {
    const d = cc?.snapshot();
    renderer.setDisplays(displaysFrom(d));
    if (d?.system) renderer.setLedRate(ledRateFromCpu(d.system.cpu));
  };
  applyData();
  const bridge = createOfficeBridge(sim, (id) => sessions?.get(id));
  const backdrop: BackdropService | undefined = hub.services.get("backdrop");

  let fps = normalizeFps(hub.settings.module("commandCenter").fps);
  let raf = 0;
  let last = 0;
  let inView = true;
  let sized = true;
  let disposed = false;

  const frame = (now: number): void => {
    raf = 0;
    if (disposed) return;
    // The -2 ms slack keeps a 30 fps target from skipping every other 60 Hz frame on float rounding.
    if (now - last >= 1000 / fps - 2) {
      last = now;
      sim.tick(now);
      lastSnap = sim.snapshot();
      renderer.draw(lastSnap, now);
      interactions.frame();
    }
    raf = requestAnimationFrame(frame);
  };
  const sync = (): void => {
    const want = !disposed && !document.hidden && inView && sized;
    if (want && raf === 0) raf = requestAnimationFrame(frame);
    if (!want && raf !== 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  bridge.seed(sessions?.list() ?? []);

  const offs: (() => void)[] = [
    hub.events.on("agent:context-started", (e) => bridge.contextStarted(e.sessionId, e.source)),
    hub.events.on("agent:context-ended", (e) => bridge.contextEnded(e.sessionId)),
    hub.events.on("session:ended", (e) => bridge.contextEnded(e.sessionId)),
    hub.events.on("session:started", (e) => bridge.observe(sessions?.get(e.sessionId))),
    hub.events.on("subagent:started", (e) => bridge.subagentStarted(e.sessionId, e.agentId, e.agentType)),
    hub.events.on("subagent:ended", (e) => bridge.subagentEnded(e.agentId)),
    hub.events.on("brain:access", (e) => bridge.access(e.sessionId, e.kind)),
    hub.events.on("display:fps-changed", (e) => {
      fps = normalizeFps(e.fps);
    }),
  ];
  if (cc) offs.push(cc.subscribe(applyData));
  if (sessions) offs.push(sessions.onState((info) => bridge.observe(info)));
  if (backdrop) offs.push(backdrop.onChange(() => renderer.setOptions({ nameTags: opts.nameTags(), brightness: opts.brightness() })));

  const theme = new MutationObserver(() => renderer.setOptions({ dark: isDark() }));
  theme.observe(document.body, { attributes: true, attributeFilter: ["class"] });

  const io = new IntersectionObserver((entries) => {
    inView = entries.some((en) => en.isIntersecting);
    sync();
  });
  io.observe(el);

  const ro = new ResizeObserver(() => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    sized = w > 0 && h > 0;
    if (sized) {
      const dpr = window.devicePixelRatio || 1;
      renderer.resize(w * dpr, h * dpr);
    }
    sync();
  });
  ro.observe(el);

  document.addEventListener("visibilitychange", sync);
  sync();

  return {
    startMatch: (table) => sim.startMatch(table),
    setLedRate: (rate) => renderer.setLedRate(rate),
    dispose(): void {
      disposed = true;
      sync();
      document.removeEventListener("visibilitychange", sync);
      interactions.dispose();
      ro.disconnect();
      io.disconnect();
      theme.disconnect();
      for (const off of offs) off();
      canvas.remove();
    },
  };
}
