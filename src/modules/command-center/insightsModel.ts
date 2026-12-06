import type { InsightsFilter, InsightsResult } from "../../core/logs/insights";
import type { RunIndexEntry } from "../../core/logs/types";

// Pure view-model of the Agent insights view (28.1). All view state lives here, never in the DOM, so 28.2's live
// refresh can re-render without losing sort, tab, filter, expanded rows or scroll.

export const TABS = ["commands", "files", "tools", "blocked", "risky", "proposals"] as const;
export type TabId = (typeof TABS)[number];
export type TableTab = Exclude<TabId, "proposals">;
export const TAB_LABELS: Readonly<Record<TabId, string>> = { commands: "Commands", files: "Files", tools: "Tools", blocked: "Blocked", risky: "Risky", proposals: "Proposals" };

export const RANGES = ["24h", "7d", "30d"] as const;
export type RangeId = (typeof RANGES)[number];
const RANGE_MS: Readonly<Record<RangeId, number>> = { "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000 };

export interface SortState {
  key: string;
  dir: "asc" | "desc";
}
export interface InsightsViewFilter {
  repo?: string;
  accountId?: string;
  range: RangeId;
}
export interface InsightsViewState {
  tab: TabId;
  /** Sort per table, so switching tabs and back keeps each one. */
  sorts: Partial<Record<TableTab, SortState>>;
  filter: InsightsViewFilter;
  /** Expanded row keys (`rowKey` output, tab-prefixed). */
  expanded: string[];
  scroll: number;
}

export type Row = InsightsResult[TableTab][number];
type Cell = string | number | undefined;
export interface Column {
  key: string;
  label: string;
  numeric: boolean;
  /** Raw value, used for sorting. */
  value(row: never): Cell;
  /** Display text; defaults to the raw value. */
  format?(v: Cell): string;
  /** Renders as a coloured risk tag. */
  tag?: boolean;
}

export const initialState = (): InsightsViewState => ({ tab: "commands", sorts: {}, filter: { range: "7d" }, expanded: [], scroll: 0 });

export function formatTokens(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}
export const formatUsd = (n: number): string => `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`;
const int = (v: Cell): string => String(v ?? 0);
const tok = (v: Cell): string => formatTokens(Number(v ?? 0));
const usd = (v: Cell): string => formatUsd(Number(v ?? 0));
const when = (v: Cell): string => (typeof v === "string" && v ? formatWhen(v) : "");

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

type Of<T extends TableTab> = InsightsResult[T][number];
const col = <R>(key: string, label: string, numeric: boolean, value: (r: R) => Cell, format?: (v: Cell) => string, tag = false): Column => ({
  key,
  label,
  numeric,
  value: value as (r: never) => Cell,
  ...(format ? { format } : {}),
  ...(tag ? { tag } : {}),
});

export const COLUMNS: Readonly<Record<TableTab, Column[]>> = {
  commands: [
    col<Of<"commands">>("key", "Command", false, (r) => r.key),
    col<Of<"commands">>("calls", "Calls", true, (r) => r.calls, int),
    col<Of<"commands">>("runs", "Sessions", true, (r) => r.runs, int),
    col<Of<"commands">>("failures", "Failures", true, (r) => r.failures, int),
    col<Of<"commands">>("resultTokens", "Result tokens", true, (r) => r.resultTokens, tok),
    col<Of<"commands">>("carriedUsd", "Carried", true, (r) => r.carriedUsd, usd),
  ],
  files: [
    col<Of<"files">>("pathRel", "File", false, (r) => r.pathRel),
    col<Of<"files">>("repo", "Repo", false, (r) => r.repo),
    col<Of<"files">>("reads", "Reads", true, (r) => r.reads, int),
    col<Of<"files">>("wholeReads", "Whole", true, (r) => r.wholeReads, int),
    col<Of<"files">>("reReads", "Re-reads", true, (r) => r.reReads, int),
    col<Of<"files">>("avgTokens", "Avg tokens", true, (r) => r.avgTokens, tok),
    col<Of<"files">>("maxTokens", "Max tokens", true, (r) => r.maxTokens, tok),
    col<Of<"files">>("carriedUsd", "Carried", true, (r) => r.carriedUsd, usd),
  ],
  tools: [
    col<Of<"tools">>("key", "Tool", false, (r) => r.key),
    col<Of<"tools">>("calls", "Calls", true, (r) => r.calls, int),
    col<Of<"tools">>("resultTokens", "Result tokens", true, (r) => r.resultTokens, tok),
    col<Of<"tools">>("carriedUsd", "Carried", true, (r) => r.carriedUsd, usd),
  ],
  blocked: [
    col<Of<"blocked">>("key", "Blocked call", false, (r) => r.key),
    col<Of<"blocked">>("count", "Count", true, (r) => r.count, int),
    col<Of<"blocked">>("sessions", "Sessions", true, (r) => r.sessions, int),
    col<Of<"blocked">>("lastSeen", "Last seen", false, (r) => r.lastSeen, when),
  ],
  risky: [
    col<Of<"risky">>("command", "Command", false, (r) => r.command),
    col<Of<"risky">>("risk", "Risk", false, (r) => r.risk, undefined, true),
    col<Of<"risky">>("attempts", "Attempts", true, (r) => r.attempts, int),
    col<Of<"risky">>("blocked", "Blocked", true, (r) => r.blocked, int),
    col<Of<"risky">>("lastSeen", "Last seen", false, (r) => r.lastSeen, when),
  ],
};

export const isTableTab = (t: TabId): t is TableTab => t !== "proposals";

/** Default sort: the biggest or most recent first. */
export function defaultSort(tab: TableTab): SortState {
  const key = { commands: "carriedUsd", files: "carriedUsd", tools: "carriedUsd", blocked: "count", risky: "attempts" }[tab];
  return { key, dir: "desc" };
}
export const sortOf = (s: InsightsViewState, tab: TableTab = s.tab as TableTab): SortState => s.sorts[tab] ?? defaultSort(tab);

/** Stable key of a row, unique across tables (expanded state and DOM patching both use it). */
export const rowKey = (tab: TableTab, row: { key: string }): string => `${tab}:${row.key}`;

/** Sorted copy; ties and missing values keep the input order, strings compare case-insensitively. */
export function applySort<T>(rows: readonly T[], sort: SortState, columns: readonly Column[]): T[] {
  const c = columns.find((x) => x.key === sort.key);
  if (!c) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i, v: c.value(r as never) }))
    .sort((a, b) => {
      const av = a.v;
      const bv = b.v;
      let d = 0;
      if (av === undefined && bv !== undefined) return 1;
      if (bv === undefined && av !== undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") d = av - bv;
      else d = String(av ?? "").localeCompare(String(bv ?? ""), undefined, { sensitivity: "base", numeric: true });
      return d !== 0 ? sign * d : a.i - b.i;
    })
    .map((x) => x.r);
}

/** Sorted rows of a tab. */
export function tabRows(result: InsightsResult, tab: TableTab, sort: SortState): Row[] {
  return applySort<Row>(result[tab] as Row[], sort, COLUMNS[tab]);
}

export const cellText = (c: Column, row: Row): string => {
  const v = c.value(row as never);
  return c.format ? c.format(v) : v === undefined ? "" : String(v);
};

// State transitions (all return a new state).
export const setTab = (s: InsightsViewState, tab: TabId): InsightsViewState => ({ ...s, tab });
export function toggleSort(s: InsightsViewState, tab: TableTab, key: string): InsightsViewState {
  const cur = sortOf(s, tab);
  const col = COLUMNS[tab].find((c) => c.key === key);
  const next: SortState = cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: col?.numeric ? "desc" : "asc" };
  return { ...s, sorts: { ...s.sorts, [tab]: next } };
}
export const setFilter = (s: InsightsViewState, patch: Partial<InsightsViewFilter>): InsightsViewState => ({ ...s, filter: { ...s.filter, ...patch } });
export const toggleExpanded = (s: InsightsViewState, key: string): InsightsViewState => ({ ...s, expanded: s.expanded.includes(key) ? s.expanded.filter((k) => k !== key) : [...s.expanded, key] });
export const setScroll = (s: InsightsViewState, scroll: number): InsightsViewState => ({ ...s, scroll });

/** The `insights.get` / `logs.runs` filter for the view filter; `since` is an ISO timestamp. */
export function toInsightsFilter(f: InsightsViewFilter, now: number, profile?: InsightsFilter["profile"]): InsightsFilter {
  return {
    ...(f.repo ? { repo: f.repo } : {}),
    ...(f.accountId ? { accountId: f.accountId } : {}),
    ...(profile ? { profile } : {}),
    since: new Date(now - RANGE_MS[f.range]).toISOString(),
  };
}

/** Sorted distinct repos and account ids of the runs (filter dropdown options). */
export function filterOptions(runs: readonly RunIndexEntry[]): { repos: string[]; accounts: string[] } {
  const repos = new Set<string>();
  const accounts = new Set<string>();
  for (const r of runs) {
    if (r.repo) repos.add(r.repo);
    if (r.accountId) accounts.add(r.accountId);
  }
  return { repos: [...repos].sort(), accounts: [...accounts].sort() };
}

/** Sessions behind a row, newest first; run ids that are not in the run list are skipped. */
export function sessionsFor(row: { runIds: readonly string[] }, runs: ReadonlyMap<string, RunIndexEntry>): RunIndexEntry[] {
  return row.runIds.map((id) => runs.get(id)).filter((r): r is RunIndexEntry => r !== undefined).sort((a, b) => b.start.localeCompare(a.start));
}

/**
 * State after a refresh delivered `result`: everything the user set (tab, sorts, filter, scroll) is kept; expanded keys
 * whose row no longer exists in any table are dropped. Returns the same object when nothing was pruned.
 */
export function applyRefresh(s: InsightsViewState, result: InsightsResult): InsightsViewState {
  const live = new Set<string>();
  for (const tab of Object.keys(COLUMNS) as TableTab[]) for (const r of result[tab] as Row[]) live.add(rowKey(tab, r));
  const expanded = s.expanded.filter((k) => live.has(k));
  return expanded.length === s.expanded.length ? s : { ...s, expanded };
}
