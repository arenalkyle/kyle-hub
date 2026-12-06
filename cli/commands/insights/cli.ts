import { parseArgs } from "node:util";
import { collectInsights } from "../../../src/core/logs/insightsService";
import type { InsightsFilter, InsightsResult } from "../../../src/core/logs/insights";
import type { LogService } from "../../../src/core/logs/types";
import { EXIT, KtError, type Io } from "../tickets/cli";
import { readLogConfig, serviceFor } from "../logs/cli";

const USAGE = "kh insights [commands|files|tools|blocked|risky] [--repo r] [--since 7d|24h|30d|ISO] [--account id] [--limit n] [--json]";
const TABLES = ["commands", "files", "tools", "blocked", "risky"] as const;
type Table = (typeof TABLES)[number];

/** `7d`, `24h`, `30m` or an ISO date/time -> ISO timestamp; undefined when unparsable. */
export function parseSince(v: string, now: Date): string | undefined {
  const m = /^(\d+)([dhm])$/.exec(v);
  if (m) return new Date(now.getTime() - Number(m[1]) * { d: 864e5, h: 36e5, m: 6e4 }[m[2] as "d" | "h" | "m"]).toISOString();
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

const usd = (n: number): string => `$${n.toFixed(2)}`;
const tok = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const day = (iso: string): string => iso.slice(0, 16).replace("T", " ");
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}~` : s);

/** Aligned plain-text table: columns in `left` are left-aligned, the rest right-aligned. */
export function formatTable(head: string[], rows: string[][], left: number[] = [0]): string[] {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (r: string[]): string => r.map((c, i) => (left.includes(i) ? c.padEnd(widths[i] ?? 0) : c.padStart(widths[i] ?? 0))).join("  ").trimEnd();
  return [line(head), ...rows.map(line)];
}

function render(table: Table, res: InsightsResult, limit: number): { rows: number; lines: string[] } {
  switch (table) {
    case "commands":
      return { rows: res.commands.length, lines: formatTable(["command", "calls", "runs", "fail", "tokens", "carried"], res.commands.slice(0, limit).map((r) => [clip(r.key, 60), String(r.calls), String(r.runs), String(r.failures), tok(r.resultTokens), usd(r.carriedUsd)])) };
    case "files":
      return { rows: res.files.length, lines: formatTable(["file", "repo", "reads", "whole", "re-reads", "avg", "max", "carried"], res.files.slice(0, limit).map((r) => [clip(r.pathRel, 60), r.repo || "-", String(r.reads), String(r.wholeReads), String(r.reReads), tok(r.avgTokens), tok(r.maxTokens), usd(r.carriedUsd)]), [0, 1]) };
    case "tools":
      return { rows: res.tools.length, lines: formatTable(["tool", "calls", "tokens", "carried"], res.tools.slice(0, limit).map((r) => [r.key, String(r.calls), tok(r.resultTokens), usd(r.carriedUsd)])) };
    case "blocked":
      return { rows: res.blocked.length, lines: formatTable(["pattern", "count", "sessions", "last seen"], res.blocked.slice(0, limit).map((r) => [clip(r.key, 60), String(r.count), String(r.sessions), day(r.lastSeen)])) };
    case "risky":
      return { rows: res.risky.length, lines: formatTable(["command", "risk", "attempts", "blocked", "last seen"], res.risky.slice(0, limit).map((r) => [clip(r.command, 60), r.risk, String(r.attempts), String(r.blocked), day(r.lastSeen)]), [0, 1]) };
  }
}

/** `kh insights [table] [--repo] [--since] [--account] [--limit] [--json]`: where tool output cost goes (run `kh logs ingest` first). */
export async function runInsights(argv: string[], io: Io, logs?: Pick<LogService, "runs" | "records">): Promise<number> {
  let p;
  try {
    p = parseArgs({ args: argv, options: { repo: { type: "string" }, since: { type: "string" }, account: { type: "string" }, limit: { type: "string" }, json: { type: "boolean" } }, strict: true, allowPositionals: true });
  } catch (e) {
    throw new KtError(EXIT.usage, `${(e as Error).message}. Usage: ${USAGE}`);
  }
  const table = (p.positionals[0] ?? "commands") as Table;
  if (!TABLES.includes(table) || p.positionals.length > 1) throw new KtError(EXIT.usage, `Unknown table "${p.positionals.join(" ")}". Usage: ${USAGE}`);
  const limit = p.values.limit === undefined ? 20 : Number(p.values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new KtError(EXIT.usage, `--limit must be a positive integer. Usage: ${USAGE}`);
  const filter: InsightsFilter = {};
  if (p.values.repo !== undefined) filter.repo = p.values.repo;
  if (p.values.account !== undefined) filter.accountId = p.values.account;
  if (p.values.since !== undefined) {
    const since = parseSince(p.values.since, io.now());
    if (since === undefined) throw new KtError(EXIT.usage, `--since must be 7d, 24h, 30d or an ISO date. Usage: ${USAGE}`);
    filter.since = since;
  }
  const res = await collectInsights(logs ?? serviceFor(io), filter, readLogConfig(io.env).prices);
  if (p.values.json === true) {
    io.out(JSON.stringify({ table, totals: res.totals, rows: res[table].slice(0, limit) }, null, 2));
    return EXIT.ok;
  }
  const out = render(table, res, limit);
  for (const l of out.lines) io.out(l);
  io.out(`${Math.min(limit, out.rows)} of ${out.rows} ${table} | ${res.totals.runs} run(s), cost ${usd(res.totals.costUsd)}, carried ${usd(res.totals.carriedUsd)}`);
  return EXIT.ok;
}
