// Toy state (pure): light switch, desk lamps, CRT static, plant rustle, vending/coffee animations.

export type LightMode = "day" | "evening";

/**
 * The light-switch override. Decision (26.1): the switch wins over the theme until Obsidian restarts. It lives in
 * this module's memory, so it survives scene remounts, a backdrop change and a theme change, and is never
 * written to storage (a restart or plugin reload starts from the theme again).
 */
let lightOverride: LightMode | undefined;
export const getLightOverride = (): LightMode | undefined => lightOverride;
export const setLightOverride = (m: LightMode | undefined): void => {
  lightOverride = m;
};

/** Evening lighting is on: the override if the switch was used, else the theme. */
export const eveningOn = (dark: boolean, override: LightMode | undefined): boolean => (override ? override === "evening" : dark);

/** The mode a click on the switch moves to. */
export const nextLight = (dark: boolean, override: LightMode | undefined): LightMode => (eveningOn(dark, override) ? "day" : "evening");

export const RUSTLE_MS = 700;
export const SNACK_MS = 900;
export const POUR_MS = 1400;

const QUIPS = {
  vending: ["Chips. Logged as research.", "A snack, billed to the token budget.", "It ate a dollar and gave back a cookie.", "Crunch. Back to work."],
  coffeeMachine: ["Fresh cup. Context windows love caffeine.", "One cup, extra strong.", "The machine gurgles proudly.", "Coffee: the real cache."],
} as const;

/** Deterministic quip pick so tests (and a double click) are stable. */
export function quip(kind: keyof typeof QUIPS, n: number): string {
  const list = QUIPS[kind];
  return list[Math.abs(Math.floor(n)) % list.length] as string;
}

/** Mutable per-scene toy state read by the renderer every frame. */
export class ToyState {
  private readonly lamps = new Set<string>();
  private readonly crtOff = new Set<string>();
  private readonly started = new Map<string, number>();

  lampOn(id: string): boolean {
    return this.lamps.has(id);
  }
  toggleLamp(id: string): boolean {
    if (!this.lamps.delete(id)) this.lamps.add(id);
    return this.lamps.has(id);
  }

  /** CRT static is on by default; a click turns it off (a flat dark screen) and back on. */
  crtStatic(id: string): boolean {
    return !this.crtOff.has(id);
  }
  toggleCrt(id: string): boolean {
    if (!this.crtOff.delete(id)) this.crtOff.add(id);
    return this.crtStatic(id);
  }

  /** Starts a timed animation (rustle, snack drop, pour) at `now`. */
  start(id: string, now: number): void {
    this.started.set(id, now);
  }
  /** 0..1 progress of a running animation, undefined when none runs (or it ended). */
  progress(id: string, now: number, durationMs: number): number | undefined {
    const t0 = this.started.get(id);
    if (t0 === undefined) return undefined;
    const p = (now - t0) / durationMs;
    if (p < 0 || p >= 1) {
      if (p >= 1) this.started.delete(id);
      return undefined;
    }
    return p;
  }
}

/** Horizontal sway (px) of a rustling plant at progress p (0..1): a damped wobble, 0 at the ends. */
export function rustleOffset(p: number | undefined): number {
  if (p === undefined) return 0;
  return Math.round(Math.sin(p * Math.PI * 6) * 1.4 * (1 - p));
}
