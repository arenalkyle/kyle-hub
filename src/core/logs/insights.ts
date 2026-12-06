import { withCarried } from "./carried";
import type { DerivedRecord, PriceTable, Profile, RunIndexEntry } from "./types";

/** Which runs feed the tables; every field narrows. `since` is an ISO timestamp or date. */
export interface InsightsFilter {
  repo?: string;
  accountId?: string;
  profile?: Profile;
  since?: string;
}

export interface CommandRow {
  key: string;
  calls: number;
  runs: number;
  failures: number;
  resultTokens: number;
  carriedUsd: number;
  runIds: string[];
}
export interface FileRow {
  key: string;
  repo: string;
  pathRel: string;
  reads: number;
  wholeReads: number;
  /** Reads beyond the first within the same run, summed over runs. */
  reReads: number;
  avgTokens: number;
  maxTokens: number;
  carriedUsd: number;
  runIds: string[];
}
export interface ToolRow {
  key: string;
  calls: number;
  resultTokens: number;
  carriedUsd: number;
  runIds: string[];
}
export interface BlockedRow {
  key: string;
  count: number;
  sessions: number;
  lastSeen: string;
  runIds: string[];
}
export interface RiskyRow {
  key: string;
  command: string;
  risk: string;
  attempts: number;
  blocked: number;
  lastSeen: string;
  runIds: string[];
}
export interface InsightsTotals {
  runs: number;
  costUsd: number;
  carriedUsd: number;
}
export interface InsightsResult {
  commands: CommandRow[];
  files: FileRow[];
  tools: ToolRow[];
  blocked: BlockedRow[];
  risky: RiskyRow[];
  totals: InsightsTotals;
}

export function filterRuns(runs: readonly RunIndexEntry[], f: InsightsFilter): RunIndexEntry[] {
  const since = f.since === undefined ? undefined : Date.parse(f.since);
  return runs.filter(
    (r) =>
      (f.repo === undefined || r.repo === f.repo) &&
      (f.accountId === undefined || r.accountId === f.accountId) &&
      (f.profile === undefined || r.profile === f.profile) &&
      (since === undefined || Number.isNaN(since) || Date.parse(r.start) >= since),
  );
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);
const add = (set: string[], id: string): void => {
  if (!set.includes(id)) set.push(id);
};
const byUsdThenTokens = <T extends { carriedUsd: number; key: string }>(a: T, b: T): number => b.carriedUsd - a.carriedUsd || a.key.localeCompare(b.key);

/**
 * Pure aggregation of derived records into the insight tables. `records` maps runId to that run's records (as read
 * from the log); carried cost is computed here, once per run. Rows keep the `runIds` behind them. Sorted by carried
 * dollars (blocked and risky by count), ties by key.
 */
export function aggregateInsights(
  runs: readonly RunIndexEntry[],
  records: ReadonlyMap<string, readonly DerivedRecord[]>,
  filter: InsightsFilter = {},
  prices?: PriceTable,
): InsightsResult {
  const selected = filterRuns(runs, filter);
  const commands = new Map<string, CommandRow>();
  const files = new Map<string, FileRow & { sumTokens: number }>();
  const tools = new Map<string, ToolRow>();
  const blocked = new Map<string, BlockedRow>();
  const risky = new Map<string, RiskyRow>();
  let carriedTotal = 0;
  let costUsd = 0;

  for (const run of selected) {
    costUsd += run.costUsd;
    const recs = withCarried(records.get(run.runId) ?? [], prices);
    const seenFiles = new Set<string>();
    const runRepo = run.repo ?? "";
    for (const r of recs) {
      const carriedUsd = num(r.carriedUsd);
      if (r.type === "tool_call") {
        const tool = str(r.tool) ?? "unknown";
        carriedTotal += carriedUsd;
        const t = tools.get(tool) ?? { key: tool, calls: 0, resultTokens: 0, carriedUsd: 0, runIds: [] };
        t.calls++;
        t.resultTokens += num(r.resultTokens);
        t.carriedUsd += carriedUsd;
        add(t.runIds, run.runId);
        tools.set(tool, t);
        const cmd = str(r.cmdNorm);
        if (cmd) {
          const c = commands.get(cmd) ?? { key: cmd, calls: 0, runs: 0, failures: 0, resultTokens: 0, carriedUsd: 0, runIds: [] };
          c.calls++;
          if (r.ok === false) c.failures++;
          c.resultTokens += num(r.resultTokens);
          c.carriedUsd += carriedUsd;
          add(c.runIds, run.runId);
          c.runs = c.runIds.length;
          commands.set(cmd, c);
        }
        const risk = str(r.risk);
        if (risk) {
          const command = str(r.cmdRaw) ?? cmd ?? "";
          const key = `${risk}\u0000${command}`;
          const k = risky.get(key) ?? { key, command, risk, attempts: 0, blocked: 0, lastSeen: "", runIds: [] };
          k.attempts++;
          if (r.blocked === true) k.blocked++;
          if (r.t > k.lastSeen) k.lastSeen = r.t;
          add(k.runIds, run.runId);
          risky.set(key, k);
        }
      } else if (r.type === "file_read") {
        const pathRel = str(r.pathRel);
        if (!pathRel) continue;
        carriedTotal += carriedUsd;
        const key = `${runRepo}\u0000${pathRel}`;
        const f = files.get(key) ?? { key, repo: runRepo, pathRel, reads: 0, wholeReads: 0, reReads: 0, avgTokens: 0, maxTokens: 0, carriedUsd: 0, runIds: [], sumTokens: 0 };
        f.reads++;
        if (r.ranged !== true) f.wholeReads++;
        if (seenFiles.has(key)) f.reReads++;
        seenFiles.add(key);
        const tokens = num(r.resultTokens);
        f.sumTokens += tokens;
        f.maxTokens = Math.max(f.maxTokens, tokens);
        f.carriedUsd += carriedUsd;
        add(f.runIds, run.runId);
        files.set(key, f);
      } else if (r.type === "permission_denied") {
        const key = str(r.pattern) ?? str(r.tool) ?? "unknown";
        const b = blocked.get(key) ?? { key, count: 0, sessions: 0, lastSeen: "", runIds: [] };
        b.count++;
        if (r.t > b.lastSeen) b.lastSeen = r.t;
        add(b.runIds, run.runId);
        b.sessions = b.runIds.length;
        blocked.set(key, b);
      }
    }
  }

  const byCount = <T extends { key: string; lastSeen: string }>(count: (x: T) => number) => (a: T, b: T): number => count(b) - count(a) || b.lastSeen.localeCompare(a.lastSeen) || a.key.localeCompare(b.key);
  return {
    commands: [...commands.values()].sort(byUsdThenTokens),
    files: [...files.values()].map(({ sumTokens, ...f }) => ({ ...f, avgTokens: f.reads > 0 ? Math.round(sumTokens / f.reads) : 0 })).sort(byUsdThenTokens),
    tools: [...tools.values()].sort(byUsdThenTokens),
    blocked: [...blocked.values()].sort(byCount((x) => x.count)),
    risky: [...risky.values()].sort(byCount((x) => x.attempts)),
    totals: { runs: selected.length, costUsd, carriedUsd: carriedTotal },
  };
}
