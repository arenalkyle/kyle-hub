import { OFFICE_LAYOUT, OfficeSim, type CharacterView, type OfficeSnapshot } from "../../../core/domain/office";
import type { CcSnapshot } from "../../../core/domain/ccData";
import { displaysFrom, ledRateFromCpu } from "./displays";
import { attachInteractions } from "./interact";
import type { PanelActions } from "./panelView";
import type { PanelId } from "./panels";
import { createOfficeRenderer, project } from "./renderer";
import { setLightOverride, ToyState, type LightMode } from "./toys";

/**
 * Standalone preview: runs the real sim and renderer on a scripted loop that repeats forever.
 * Query flags: `?load=48` seeds that many characters (half workers, half interns) instead of the script,
 * `?perf=1` times 120 frames and prints the average in the page title, `?dark=1` evening lighting, `?bright=0..1` evening light level, `?names=0` hides name tags.
 * `?zoom=3&cx=<base px>&cy=<base px>` sets the initial camera (base pixels of the room), and `?tile=x,y` centres the view on a tile.
 * `?match=1` starts a ping-pong match at table 0 right away (`?match=2` at table 1; add `&at=40` to see it in progress).
 * Interactivity (26.1): hover outlines and tooltips and clicks work as in Obsidian; a worker click shows a popover (no terminal here).
 * `?freeze=1` stops after the first frame (stills of toys mid-animation, with `&age=<ms>`). `?light=day|evening` sets the light switch; headless runs cannot hover, so `?hover=<css x>,<css y>` forces a hover there,
 * `?clickat=<css x>,<css y>` clicks there and `?click=<prop type>` (arcade, vending, coffeeMachine, pingPong, lightSwitch, ...) or
 * `?click=character` clicks the first drawn one, all right after the first frame.
 * Live data (26.2): the preview feeds fake ccData to the TV, whiteboard, cork board and server LEDs (`?cpu=0..100`), and `?popover=server|whiteboard|tv|cork|boss|door` opens that panel after the first frame
 * (`&press=<button id>` then clicks a panel button, e.g. `door-session` for the confirm step, `retro-run`; `&retro=running|done|error` seeds the boss run state).
 * `?ambient=N` sets the ambient crowd (default 10; 0 turns it off).
 * Drag to pan, wheel to zoom, double-click to reset the view.
 */
const NAMES = ["MAPLE", "ORION", "NOVA", "PIXEL", "KODA", "FERN", "QUILL", "BOLT", "ZED", "ILA", "RUNE", "TOFU"];
const COLOURS = ["#4f8fbf", "#b5483a", "#6d8b4a", "#8a6fb5", "#e4a45c", "#3fa6a0"];
const CYCLE_S = 60;

/** `?demo=1`: adds characters at the ping-pong tables and with a mug, to check the 24.2 poses (lounge sitters now come from the sim: idle workers reach the sofas after ~40 s, try `?at=50`). */
function demoChars(now: number): CharacterView[] {
  const out: CharacterView[] = [];
  const look = (n: number): CharacterView["look"] => ({ outfit: n % 8, skin: n % 5, hairStyle: n % 4, hairColor: n % 6 });
  const mk = (id: string, role: CharacterView["role"], x: number, y: number, dir: CharacterView["dir"], pose: CharacterView["pose"], n: number): void => {
    out.push({ key: id, id, role, name: id, look: look(n), x, y, dir, pose, frame: Math.floor(now / 250) % 2, carrying: false });
  };
  OFFICE_LAYOUT.pingPong.forEach((p, i) => {
    const y = p.table.y + 1.5;
    mk(`pa${i}`, "worker", p.table.x - 0.5, y, p.players[0].dir, "play", i + 2);
    mk(`pb${i}`, i === 0 ? "intern" : "worker", p.table.x + p.table.w + 0.5, y, p.players[1].dir, "play", i + 5);
  });
  const c = OFFICE_LAYOUT.pois.find((q) => q.kind === "coffee");
  if (c) {
    mk("dk1", "worker", c.tile.x + 0.5, c.tile.y + 0.5, "NE", "drink", 3);
    mk("dk2", "intern", c.tile.x + 1.5, c.tile.y + 0.5, "SW", "drink", 6);
  }
  const d = OFFICE_LAYOUT.desks.filter((q) => q.facing === "SW").slice(0, 3);
  d.forEach((q, i) => mk(`fr${i}`, i === 1 ? "intern" : "worker", q.seat.x + 0.5, q.seat.y + 0.5, "SW", i === 2 ? "sit-idle" : "sit-type", i + 1));
  return out;
}

/** A smooth-ish deterministic series for fake data. */
const wave = (n: number, mid: number, amp: number, seed: number): number[] => Array.from({ length: n }, (_, i) => mid + amp * Math.sin(i * seed + 1) * Math.cos(i * seed * 0.37));

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;

interface Step {
  t: number;
  run(sim: OfficeSim): void;
}

/** One cycle of events in seconds. Ids are reused across cycles, so ended panes come back as new characters. */
function script(): Step[] {
  const name = (): string => pick(NAMES);
  const colour = (): string => pick(COLOURS);
  // extra seeded workers so the big room is not empty: some working, some idle (they drift to the lounge after ~30 s)
  const extra = "efghjklmnpqr".split("").map((id, i): Step[] => [
    { t: 0, run: (s) => s.contextStarted({ id, name: name(), color: colour(), seeded: true }) },
    ...(i % 3 === 2 ? [] : [{ t: 0.1, run: (s: OfficeSim) => s.setActivity({ id, activity: "working" }) }]),
  ]).flat();
  return [
    ...extra,
    { t: 0, run: (s) => s.contextStarted({ id: "a", name: name(), color: colour(), seeded: true }) },
    { t: 0, run: (s) => s.contextStarted({ id: "b", name: name(), color: colour(), seeded: true }) },
    { t: 0.1, run: (s) => s.setActivity({ id: "a", activity: "working" }) },
    { t: 0.1, run: (s) => s.setActivity({ id: "b", activity: "working" }) },
    { t: 3, run: (s) => s.contextStarted({ id: "c", name: name(), color: colour() }) },
    { t: 8, run: (s) => s.access({ id: "a", kind: "read" }) },
    { t: 12, run: (s) => s.access({ id: "b", kind: "search" }) },
    { t: 14, run: (s) => s.subagentStarted({ id: "i1", parentId: "a", name: "scout" }) },
    { t: 18, run: (s) => s.access({ id: "c", kind: "read" }) },
    { t: 20, run: (s) => s.setActivity({ id: "c", activity: "needs-input" }) },
    { t: 24, run: (s) => s.setActivity({ id: "c", activity: "working" }) },
    { t: 26, run: (s) => s.access({ id: "b", kind: "search" }) },
    { t: 30, run: (s) => s.subagentEnded({ id: "i1" }) },
    { t: 32, run: (s) => s.contextStarted({ id: "d", name: name(), color: colour() }) },
    { t: 36, run: (s) => s.contextEnded({ id: "c" }) },
    { t: 40, run: (s) => s.access({ id: "a", kind: "search" }) },
    { t: 44, run: (s) => s.setActivity({ id: "b", activity: "idle" }) },
    { t: 48, run: (s) => s.setActivity({ id: "b", activity: "working" }) },
    { t: 50, run: (s) => s.contextEnded({ id: "d" }) },
    { t: 53, run: (s) => s.contextStarted({ id: "c", name: name(), color: colour() }) },
    { t: 56, run: (s) => s.setActivity({ id: "c", activity: "working" }) },
    { t: 58, run: (s) => s.contextEnded({ id: "a" }) },
    { t: 58, run: (s) => s.contextEnded({ id: "b" }) },
    { t: 58.5, run: (s) => s.contextEnded({ id: "c" }) },
  ];
}

function start(): void {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById("office");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const lightParam = params.get("light");
  const light: LightMode | undefined = lightParam === "day" || lightParam === "evening" ? lightParam : undefined;
  setLightOverride(light);
  const toys = new ToyState();
  /** A frozen preview keeps one clock, so repaints after a resize show the same moment of a toy animation. */
  let frozenAt = 0;
  const clock = (): number => (frozenAt > 0 ? frozenAt : performance.now());
  const renderer = createOfficeRenderer(canvas, {
    nameTags: params.get("names") !== "0",
    dark: params.get("dark") === "1",
    brightness: Number(params.get("bright") ?? 0.6),
    light,
  }, toys);
  let lightNow = light;
  let lastSnap: OfficeSnapshot = { boss: { pose: "type", papers: 0 }, chars: [], matches: [], tick: 0 };
  const layer = document.getElementById("layer") ?? document.body;
  const retroRun = params.get("retro");
  const fake: CcSnapshot = {
    at: Date.now(),
    system: { cpu: Number(params.get("cpu") ?? 35), ramUsedGb: 21.4, ramTotalGb: 32, gpu: { name: "RTX 4080", load: 23, memUsedMb: 5120, memTotalMb: 16384, tempC: 58, powerW: 96 }, history: { cpu: wave(60, 35, 25, 0.4), ram: wave(60, 20, 3, 0.2), gpuLoad: wave(60, 25, 20, 0.7), gpuTemp: wave(60, 56, 6, 0.3) } },
    brain: { score: Number(params.get("score") ?? 87), docs: 142, scripts: 12, skills: 9, agents: 6, notesRead: 38, humanOpens: 11, writes: 7, searches: 15, activeAgents: 3 },
    spend: { today: 6.4, last7: 41.2, last30: 168.9, daily: wave(30, 5, 4, 0.5).map((v) => Math.max(0.2, v)) },
    usage: [
      { accountId: "home", label: "Home", source: "estimate", bars: [{ id: "session", label: "Session", percent: 42, reset: "2h 10m" }, { id: "week", label: "Week", percent: 71, reset: "3d" }] },
      { accountId: "work", label: "Work", source: "estimate", dollars: { today: "$3.10", month: "$88.00", budget: "$200.00", budgetPercent: 44 } },
    ],
    queue: { triage: 4, running: 6, needsYou: 2, queue: 11 },
    retro: { lastRetroAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), sessionsSince: 9, nudgeAt: 8, lastNote: "Brain/retros/2026-12-04-1810.md", ...(retroRun === "running" || retroRun === "done" || retroRun === "error" ? { run: { state: retroRun, text: retroRun === "running" ? "Reading recent sessions…" : retroRun === "done" ? "Retro done: 1 new ticket. Note: Brain/retros/2026-12-05-0900.md." : "Retro failed: LLM capped" } } : {}) },
    sessionsClosedToday: 5,
  };
  const actions: PanelActions = {
    data: () => fake,
    subscribe: () => () => undefined,
    runRetro: () => console.log("run retro"),
    openInsights: () => console.log("open insights"),
    openNote: (p) => console.log(`open note ${p}`),
    openTickets: () => console.log("open tickets"),
    canStartSession: () => true,
    nextTicket: () => "TIX-12",
    startSession: () => Promise.resolve({ ok: true, message: "Started Claude 4." }),
    launchTicket: (id) => Promise.resolve({ ok: true, message: `Launched ${id}.` }),
  };
  renderer.setDisplays(displaysFrom(fake));
  renderer.setLedRate(ledRateFromCpu(fake.system?.cpu ?? 0));
  const interactions = attachInteractions({
    actions,
    canvas,
    renderer,
    layer,
    toys,
    snapshot: () => lastSnap,
    now: clock,
    focusSession: (id) => {
      console.log(`focus session ${id}`);
      const p = renderer.find("worker");
      interactions.popover.open({ anchor: { sx: ((p?.bounds.x0 ?? 0) + (p?.bounds.x1 ?? 0)) / 2, sy: p?.bounds.y0 ?? 0 }, title: "Focus terminal", lines: [`session ${id}`] });
    },
    startMatch: (table) => sim.startMatch(table),
    dark: () => params.get("dark") === "1",
    light: () => lightNow,
    setLight: (mode) => {
      lightNow = mode;
      setLightOverride(mode);
      renderer.setOptions({ light: mode });
    },
  });
  const zoom = Number(params.get("zoom"));
  const tile = (params.get("tile") ?? "").split(",").map(Number);
  const focus = tile.length === 2 && tile.every(Number.isFinite) ? project(tile[0] as number, tile[1] as number) : undefined;
  if (zoom > 0) {
    renderer.setCamera({
      zoom,
      cx: focus?.sx ?? (Number(params.get("cx")) || undefined),
      cy: focus?.sy ?? (Number(params.get("cy")) || undefined),
    } as Partial<import("./renderer").Camera>);
  }
  const sim = new OfficeSim({ ambient: Math.max(0, Number(params.get("ambient") ?? 10) || 0) });
  const load = Math.min(48, Math.max(0, Number(params.get("load") ?? 0) || 0));
  const steps = load > 0 ? [] : script();
  for (let i = 0; i < load; i++) {
    const id = `l${i}`;
    if (i % 2 === 0) {
      sim.contextStarted({ id, name: pick(NAMES), color: pick(COLOURS), seeded: true });
      sim.setActivity({ id, activity: "working" });
    } else {
      sim.subagentStarted({ id, parentId: `l${i - 1}`, name: "scout" });
    }
  }
  const matchAt = Number(params.get("match") ?? 0);
  if (matchAt > 0) sim.startMatch(matchAt - 1);
  const fit = (): void => {
    const dpr = window.devicePixelRatio || 1;
    renderer.resize(window.innerWidth * dpr, window.innerHeight * dpr);
    // a resize clears the canvas: a frozen preview repaints right away
    if (params.get("freeze") === "1" && lastSnap.tick > 0) renderer.draw(lastSnap, clock());
  };
  fit();
  window.addEventListener("resize", fit);

  // `?at=<seconds>` fast-forwards the sim to that point of the cycle before the first frame.
  const at = Math.max(0, Number(params.get("at") ?? 0) || 0);
  let cycleStart = performance.now() - at * 1000;
  let next = 0;
  const advance = (now: number): void => {
    if (now - cycleStart >= CYCLE_S * 1000) {
      cycleStart += CYCLE_S * 1000;
      next = 0;
    }
    const t = (now - cycleStart) / 1000;
    while (next < steps.length && (steps[next]?.t ?? Infinity) <= t) {
      steps[next]?.run(sim);
      next += 1;
    }
    sim.tick(now);
  };
  for (let ms = 0; ms < at * 1000; ms += 100) advance(cycleStart + ms);
  if (params.get("perf") === "1") {
    const t0 = performance.now();
    const n = 120;
    for (let i = 0; i < n; i++) {
      const now = performance.now();
      advance(now);
      renderer.draw(sim.snapshot(), now);
    }
    const ms = (performance.now() - t0) / n;
    const res = `perf ${ms.toFixed(2)} ms/frame (${canvas.width}x${canvas.height}, ${sim.snapshot().chars.length} chars)`;
    document.title = res;
    console.log(res);
    document.body.append(Object.assign(document.createElement("pre"), { id: "perf", textContent: res }));
  }
  const withDemo = (snap: OfficeSnapshot, now: number): OfficeSnapshot => (params.get("demo") === "1" ? { ...snap, chars: [...snap.chars, ...demoChars(now)] } : snap);
  const xy = (key: string): [number, number] | undefined => {
    const v = (params.get(key) ?? "").split(",").map(Number);
    return v.length === 2 && v.every(Number.isFinite) ? [v[0] as number, v[1] as number] : undefined;
  };
  const hoverP = xy("hover"), clickP = xy("clickat"), clickT = params.get("click");
  let frames = 0;
  const frame = (): void => {
    const now = performance.now();
    advance(now);
    lastSnap = withDemo(sim.snapshot(), now);
    renderer.draw(lastSnap, now);
    interactions.frame();
    frames += 1;
    if (frames === 1) {
      if (params.get("freeze") === "1") frozenAt = performance.now();
      if (hoverP) interactions.hoverAt(hoverP[0], hoverP[1]);
      if (clickP) interactions.clickAt(clickP[0], clickP[1]);
      const pop = params.get("popover");
      const ids: Record<string, PanelId> = { server: "system", whiteboard: "brain", tv: "spend", cork: "queue", boss: "boss", door: "door" };
      if (pop && ids[pop]) {
        interactions.openPanel(ids[pop] as PanelId);
        const press = params.get("press");
        if (press) (document.querySelector(`[data-panel-button="${press}"]`) as HTMLElement | null)?.click();
      }
      if (clickT) {
        const type = clickT === "character" ? lastSnap.chars.find((c) => c.role === "worker")?.role ?? "worker" : clickT;
        interactions.activate(type);
        // `?age=<ms>` rewinds the started animation (to see a toy mid-way in a still)
        const age = Number(params.get("age") ?? 0);
        const id = renderer.find(type)?.target.id;
        if (age > 0 && id) toys.start(id, clock() - age);
      }
      // headless runs may never reach a second frame: redraw once so the outline and toy state show
      renderer.draw(lastSnap, clock());
    }
    if (params.get("freeze") !== "1") window.setTimeout(() => requestAnimationFrame(frame), 33);
  };
  requestAnimationFrame(frame);
}

try { start(); } catch (e) { document.body.append(Object.assign(document.createElement("pre"), { id: "err", textContent: String(e instanceof Error ? e.stack : e) })); }
window.addEventListener("error", (e) => {
  document.title = `error: ${e.message}`;
  document.body.append(Object.assign(document.createElement("pre"), { id: "err", textContent: `${e.message}\n${e.error?.stack ?? ""}` }));
});
