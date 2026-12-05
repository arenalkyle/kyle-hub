import { OfficeSim } from "../../../core/domain/office";
import { attachCameraControls } from "./controls";
import { createOfficeRenderer } from "./renderer";

/**
 * Standalone preview: runs the real sim and renderer on a scripted loop that repeats forever.
 * Query flags: `?dark=1` evening lighting, `?bright=0..1` evening light level, `?names=0` hides name tags.
 * Drag to pan, wheel to zoom, double-click to reset the view.
 */
const NAMES = ["MAPLE", "ORION", "NOVA", "PIXEL", "KODA", "FERN", "QUILL", "BOLT", "ZED", "ILA", "RUNE", "TOFU"];
const COLOURS = ["#4f8fbf", "#b5483a", "#6d8b4a", "#8a6fb5", "#e4a45c", "#3fa6a0"];
const CYCLE_S = 60;

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;

interface Step {
  t: number;
  run(sim: OfficeSim): void;
}

/** One cycle of events in seconds. Ids are reused across cycles, so ended panes come back as new characters. */
function script(): Step[] {
  const name = (): string => pick(NAMES);
  const colour = (): string => pick(COLOURS);
  return [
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
  const renderer = createOfficeRenderer(canvas, {
    nameTags: params.get("names") !== "0",
    dark: params.get("dark") === "1",
    brightness: Number(params.get("bright") ?? 0.6),
  });
  attachCameraControls(canvas, renderer);
  const sim = new OfficeSim();
  const steps = script();
  const fit = (): void => {
    const dpr = window.devicePixelRatio || 1;
    renderer.resize(window.innerWidth * dpr, window.innerHeight * dpr);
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
  const frame = (): void => {
    const now = performance.now();
    advance(now);
    renderer.draw(sim.snapshot(), now);
    window.setTimeout(() => requestAnimationFrame(frame), 33);
  };
  requestAnimationFrame(frame);
}

start();
