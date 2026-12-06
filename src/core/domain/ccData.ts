// Snapshot types of the `ccData` service (ADR-0015, 2026-12-05 amendment 2): the Command Center's live numbers
// (system, brain vitals, spend, usage, queue, retro) for any scene that wants to show them. A part is absent
// while the module behind it is off.

export interface CcSystem {
  cpu: number;
  ramUsedGb: number;
  ramTotalGb: number;
  gpu?: { name: string; load: number; memUsedMb: number; memTotalMb: number; tempC: number; powerW: number };
  /** Short histories for sparklines, oldest first. */
  history: { cpu: number[]; ram: number[]; gpuLoad: number[]; gpuTemp: number[] };
}

export interface CcBrain {
  /** Vault health score 0..100. */
  score?: number;
  docs: number;
  scripts: number;
  skills: number;
  agents: number;
  /** Last hour. */
  notesRead: number;
  humanOpens: number;
  writes: number;
  searches: number;
  /** Agents that touched the vault within 5 minutes. */
  activeAgents: number;
}

export interface CcSpend {
  today: number;
  last7: number;
  last30: number;
  /** Daily cost for the last 30 days, oldest first, today last. */
  daily: number[];
}

export interface CcUsageRow {
  accountId: string;
  label: string;
  source: string;
  bars?: { id: "session" | "week"; label: string; percent: number; reset: string }[];
  dollars?: { today: string; month: string; budget?: string; budgetPercent?: number };
}

export interface CcQueue {
  triage: number;
  running: number;
  needsYou: number;
  queue: number;
}

export interface CcRetroRun {
  state: "running" | "done" | "error";
  text: string;
}

export interface CcRetro {
  /** ISO. */
  lastRetroAt?: string;
  sessionsSince: number;
  nudgeAt: number;
  /** Vault-relative path of the latest retro note. */
  lastNote?: string;
  run?: CcRetroRun;
}

export interface CcSnapshot {
  /** Epoch ms of the last publish. */
  at: number;
  system?: CcSystem;
  brain?: CcBrain;
  spend?: CcSpend;
  usage?: CcUsageRow[];
  queue?: CcQueue;
  retro?: CcRetro;
  /** Terminal sessions that ended today (this Obsidian run). */
  sessionsClosedToday?: number;
}

/** Published by the command-center module. Snapshots are plain data; `subscribe` fires on every publish. */
export interface CcDataService {
  snapshot(): CcSnapshot;
  subscribe(cb: () => void): () => void;
  /** Starts the retro (same action as the HUD chip); progress shows in `snapshot().retro.run`. No-op while one runs. */
  runRetro(): void;
  /** Opens the Agent insights view (command center module); no-op while that module is off. */
  openInsights(): void;
}
