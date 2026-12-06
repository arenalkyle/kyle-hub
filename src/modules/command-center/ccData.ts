import type { CcBrain, CcDataService, CcQueue, CcRetro, CcRetroRun, CcSnapshot, CcSpend, CcSystem } from "../../core/domain/ccData";
import type { RetroStatus } from "../../core";
import type { BrainInventory } from "../../core/brain/inventory";
import type { SensorSample } from "./sensors";
import { activeAgentCount, dayKey, humanOpenCount, noteReadCount, spendTotals, type CommandCenterModel, type Part, type VitalsSample } from "./model";
import type { SpendDay } from "../../core/logs/types";

/** The `ccData` service plus the publishing side used by the Command Center view (one refresh, no second poll). */
export interface CcDataStore extends CcDataService {
  /** Merges `patch` into the snapshot and notifies subscribers. */
  publish(patch: Partial<Omit<CcSnapshot, "at">>): void;
  /** The view registers what "Run retro" does while it is open. */
  setRetroRunner(run: (() => void) | undefined): void;
  /** The module registers what "open insights" does. */
  setInsightsOpener(open: (() => void) | undefined): void;
  /** Counts a terminal session that ended (resets when the local day changes). */
  sessionEnded(now?: Date): void;
}

export function createCcDataStore(): CcDataStore {
  let snap: CcSnapshot = { at: Date.now() };
  const subs = new Set<() => void>();
  let runner: (() => void) | undefined;
  let insights: (() => void) | undefined;
  let closed = { day: dayKey(new Date()), n: 0 };
  const emit = (): void => {
    snap = { ...snap, at: Date.now() };
    for (const cb of [...subs]) {
      try {
        cb();
      } catch (e) {
        console.error("kyle-hub: ccData subscriber failed", e);
      }
    }
  };
  return {
    snapshot: () => snap,
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    runRetro: () => runner?.(),
    openInsights: () => insights?.(),
    setInsightsOpener(open) {
      insights = open;
    },
    publish(patch) {
      snap = { ...snap, ...patch };
      emit();
    },
    setRetroRunner(run) {
      runner = run;
    },
    sessionEnded(now = new Date()) {
      const day = dayKey(now);
      closed = day === closed.day ? { day, n: closed.n + 1 } : { day, n: 1 };
      snap = { ...snap, sessionsClosedToday: closed.n };
      emit();
    },
  };
}

const ramOf = (s: SensorSample): number => s.ramUsedGb;

/** System part from the sampler's ring buffer (empty history gives undefined). */
export function ccSystem(history: readonly SensorSample[], keep = 60): CcSystem | undefined {
  const last = history[history.length - 1];
  if (!last) return undefined;
  const tail = history.slice(-keep);
  return {
    cpu: last.cpuLoad,
    ramUsedGb: last.ramUsedGb,
    ramTotalGb: last.ramTotalGb,
    ...(last.gpu ? { gpu: { ...last.gpu } } : {}),
    history: {
      cpu: tail.map((s) => s.cpuLoad),
      ram: tail.map(ramOf),
      gpuLoad: tail.map((s) => s.gpu?.load ?? 0),
      gpuTemp: tail.map((s) => s.gpu?.tempC ?? 0),
    },
  };
}

/** Spend part: totals plus the 30-day series (today last). */
export function ccSpend(spend: readonly SpendDay[], now: Date): CcSpend {
  return { ...spendTotals(spend, now), daily: spend.map((s) => s.costUsd) };
}

/** Brain part from the health score, the inventory and the live vault samples (last hour). */
export function ccBrain(score: number | undefined, inv: BrainInventory | undefined, samples: readonly VitalsSample[], now: number): CcBrain {
  const count = (kind: VitalsSample["kind"]): number => samples.filter((x) => x.kind === kind).length;
  return {
    ...(score !== undefined ? { score } : {}),
    docs: inv?.docs ?? 0,
    scripts: inv?.scripts ?? 0,
    skills: inv?.skills ?? 0,
    agents: inv?.agents ?? 0,
    notesRead: noteReadCount(samples),
    humanOpens: humanOpenCount(samples),
    writes: count("write"),
    searches: count("search"),
    activeAgents: activeAgentCount(samples, now),
  };
}

/** Queue counts from the model's tiles (a disabled or failed tile counts as 0). */
export function ccQueue(m: CommandCenterModel): CcQueue {
  const n = (id: string): number => {
    const t = m.tiles.find((x) => x.id === id);
    return t?.state === "ok" ? Number(t.value) || 0 : 0;
  };
  return { triage: n("triage"), running: n("running"), needsYou: n("needs-attention"), queue: n("queue") };
}

/** Retro part (undefined while the term module is off). */
export function ccRetro(p: Part<RetroStatus> | undefined, run: CcRetroRun | undefined): CcRetro | undefined {
  if (!p || p.state !== "ok") return undefined;
  const r = p.value;
  return {
    ...(r.lastRetroAt !== undefined ? { lastRetroAt: r.lastRetroAt } : {}),
    sessionsSince: r.sessionsSince,
    nudgeAt: r.nudgeAt,
    ...(r.lastNote !== undefined ? { lastNote: r.lastNote } : {}),
    ...(run ? { run } : {}),
  };
}
