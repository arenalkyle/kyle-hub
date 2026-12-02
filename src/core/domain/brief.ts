/**
 * Morning brief (pure): when it is due, which days it covers, and its markdown.
 * All day boundaries are calendar days in `tz` (an IANA zone, default US Central).
 */

export const DEFAULT_BRIEF_TZ = "America/Chicago";
export const DEFAULT_BRIEF_HOUR = 8;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function splitKey(key: string): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return [y, m, d];
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f;
}

/** True when `tz` is a zone this runtime knows. */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

/** Wall-clock parts of instant `d` in `tz`. */
export function zonedParts(d: Date, tz: string): ZonedParts & { second: number } {
  const p: Record<string, number> = {};
  for (const x of partsFormatter(tz).formatToParts(d)) if (x.type !== "literal") p[x.type] = Number(x.value);
  const n = (k: string): number => p[k] ?? 0;
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour") === 24 ? 0 : n("hour"), minute: n("minute"), second: n("second") };
}

/** Instant of 00:00 on calendar day `key` (`YYYY-MM-DD`) in `tz` (DST-safe). */
export function zonedMidnight(key: string, tz: string): Date {
  const [y, m, d] = splitKey(key);
  const target = Date.UTC(y, m - 1, d);
  let t = target;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(t), tz);
    const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const next = t - (wall - target);
    if (next === t) break;
    t = next;
  }
  return new Date(t);
}

const p2 = (n: number): string => String(n).padStart(2, "0");
export const dayKeyOf = (p: Pick<ZonedParts, "year" | "month" | "day">): string => `${p.year}-${p2(p.month)}-${p2(p.day)}`;

/** 0 = Sunday … 6 = Saturday, for calendar day `key`. */
export function weekdayOf(key: string): number {
  const [y, m, d] = splitKey(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = splitKey(key);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`;
}

const isWeekday = (key: string): boolean => {
  const w = weekdayOf(key);
  return w >= 1 && w <= 5;
};

/**
 * The brief key (today's date in `tz`) when a brief should be shown now: a weekday, at or after
 * `hour`, and not yet acknowledged today. Undefined otherwise.
 */
export function briefDue(now: Date, tz: string, hour: number, acknowledged: string | undefined): string | undefined {
  const p = zonedParts(now, tz);
  const key = dayKeyOf(p);
  if (!isWeekday(key) || p.hour < hour || acknowledged === key) return undefined;
  return key;
}

export interface BriefWindow {
  /** Brief key: the weekday it is shown on. */
  key: string;
  /** First covered day (the previous weekday). */
  firstDay: string;
  /** Last covered day (the day before `key`). */
  lastDay: string;
  from: Date;
  to: Date;
}

/** Covers the previous weekday through yesterday: Monday's brief covers Friday, Saturday and Sunday. */
export function briefWindow(key: string, tz: string): BriefWindow {
  let first = addDays(key, -1);
  while (!isWeekday(first)) first = addDays(first, -1);
  return { key, firstDay: first, lastDay: addDays(key, -1), from: zonedMidnight(first, tz), to: zonedMidnight(key, tz) };
}

// ---- content ----

export interface BriefCommit {
  hash: string;
  /** ISO commit time. */
  t: string;
  subject: string;
  /** Repo top-level folder. */
  root: string;
}

export interface BriefRun {
  runId: string;
  start: string;
  end?: string;
  durationMs: number;
  costUsd: number;
  repo?: string;
  cwd?: string;
  /** Repo top-level folder of `cwd`, when it is a git repo. */
  root?: string;
  ticketId?: string;
  ticketTitle?: string;
  outcome?: string;
  errors: number;
  filesChanged: string[];
}

export interface BriefTicketEntry {
  /** ISO or local `YYYY-MM-DD HH:mm`. */
  t: string;
  text: string;
}

export interface BriefTicket {
  id: string;
  title: string;
  status: string;
  created: boolean;
  entries: BriefTicketEntry[];
}

export interface BriefInput {
  window: BriefWindow;
  tz: string;
  runs: BriefRun[];
  commits: BriefCommit[];
  tickets: BriefTicket[];
}

/** Commits are given to the session in the same repo whose span (plus a short grace) holds them. */
const COMMIT_GRACE_MS = 10 * 60_000;
const MAX_FILES = 8;
const MAX_TICKET_ENTRIES = 6;

function fmt(d: Date, tz: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts }).format(d);
}
const clock = (iso: string, tz: string): string => fmt(new Date(iso), tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayClock = (iso: string, tz: string): string => `${fmt(new Date(iso), tz, { weekday: "short" })} ${clock(iso, tz)}`;
const dayLabel = (key: string, tz: string): string => fmt(zonedMidnight(key, tz), tz, { weekday: "long", month: "short", day: "numeric" });

export function formatDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${p2(m % 60)}m`;
}

const usd = (n: number): string => `$${n.toFixed(2)}`;
const oneLine = (s: string, max = 140): string => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const baseName = (p: string): string => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? p;
const sameRoot = (a: string | undefined, b: string): boolean => !!a && a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

/** Assigns each commit to at most one run (closest start wins); returns run index → commits and the rest. */
export function attributeCommits(runs: readonly BriefRun[], commits: readonly BriefCommit[]): { byRun: BriefCommit[][]; other: BriefCommit[] } {
  const byRun = runs.map(() => [] as BriefCommit[]);
  const other: BriefCommit[] = [];
  for (const c of commits) {
    const ct = Date.parse(c.t);
    let best = -1;
    let bestStart = -Infinity;
    runs.forEach((r, i) => {
      if (!sameRoot(r.root, c.root)) return;
      const s = Date.parse(r.start);
      const e = Date.parse(r.end ?? r.start) + COMMIT_GRACE_MS;
      if (ct >= s && ct <= e && s > bestStart) {
        best = i;
        bestStart = s;
      }
    });
    (byRun[best] ?? other).push(c);
  }
  return { byRun, other };
}

/** The brief note: headline totals, then sessions (with their commits), other commits, and ticket activity. */
export function renderBrief(input: BriefInput): string {
  const { window: w, tz } = input;
  const runs = [...input.runs].sort((a, b) => a.start.localeCompare(b.start));
  const commits = [...input.commits].sort((a, b) => a.t.localeCompare(b.t));
  const { byRun, other } = attributeCommits(runs, commits);
  const totalMs = runs.reduce((s, r) => s + r.durationMs, 0);
  const totalUsd = runs.reduce((s, r) => s + r.costUsd, 0);
  const covered = w.firstDay === w.lastDay ? dayLabel(w.firstDay, tz) : `${dayLabel(w.firstDay, tz)} to ${dayLabel(w.lastDay, tz)}`;
  const out: string[] = [];
  out.push(`# Morning brief: ${dayLabel(w.key, tz)}`, "", `Covers ${covered} (${tz}).`, "");
  const plural = (n: number, s: string): string => `${n} ${s}${n === 1 ? "" : "s"}`;
  out.push(`**${plural(runs.length, "session")} · ${formatDuration(totalMs)} · ${usd(totalUsd)} · ${plural(commits.length, "commit")} · ${plural(input.tickets.length, "ticket")} touched**`, "");

  out.push("## Sessions", "");
  if (runs.length === 0) out.push("No Claude sessions.", "");
  runs.forEach((r, i) => {
    const where = r.repo ?? (r.cwd ? baseName(r.cwd) : "unknown folder");
    const ticket = r.ticketId ? ` · ${r.ticketId}${r.ticketTitle ? ` ${oneLine(r.ticketTitle, 80)}` : ""}` : "";
    const span = `${dayClock(r.start, tz)}–${clock(r.end ?? r.start, tz)}`;
    out.push(`### ${where}${ticket}`, "");
    const facts = [`${span} (${formatDuration(r.durationMs)})`, usd(r.costUsd)];
    if (r.outcome) facts.push(`outcome: ${r.outcome}`);
    if (r.errors > 0) facts.push(plural(r.errors, "tool error"));
    out.push(`- ${facts.join(" · ")}`);
    const cs = byRun[i] ?? [];
    if (cs.length > 0) {
      out.push(`- Commits (${cs.length}):`);
      for (const c of cs) out.push(`  - \`${c.hash}\` ${oneLine(c.subject)}`);
    }
    if (r.filesChanged.length > 0) {
      const shown = r.filesChanged.slice(0, MAX_FILES).map((f) => `\`${f}\``).join(", ");
      const more = r.filesChanged.length > MAX_FILES ? ` and ${r.filesChanged.length - MAX_FILES} more` : "";
      out.push(`- Files changed (${r.filesChanged.length}): ${shown}${more}`);
    }
    if (cs.length === 0 && r.filesChanged.length === 0) out.push("- No commits or file changes.");
    out.push("");
  });

  if (other.length > 0) {
    out.push("## Other commits", "");
    const roots = [...new Set(other.map((c) => c.root))];
    for (const root of roots) {
      out.push(`### ${baseName(root)}`, "");
      for (const c of other.filter((x) => x.root === root)) out.push(`- \`${c.hash}\` ${oneLine(c.subject)} (${dayClock(c.t, tz)})`);
      out.push("");
    }
  }

  out.push("## Tickets", "");
  if (input.tickets.length === 0) out.push("No ticket activity.", "");
  for (const t of [...input.tickets].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))) {
    out.push(`- **${t.id}** ${oneLine(t.title, 100)}: now *${t.status}*${t.created ? " (new)" : ""}`);
    const entries = [...t.entries].sort((a, b) => a.t.localeCompare(b.t));
    for (const e of entries.slice(-MAX_TICKET_ENTRIES)) out.push(`  - ${e.t.slice(5, 16).replace("T", " ")} ${oneLine(e.text)}`);
  }
  out.push("");
  return out.join("\n");
}

/** Parses a feed time (`YYYY-MM-DD HH:mm`, machine-local) or ISO string; NaN when unparsable. */
export function parseLocalTime(s: string): number {
  return new Date(s.length === 10 ? `${s}T00:00:00` : s.replace(" ", "T")).getTime();
}

/** Parses `git log --format=%h%x1f%cI%x1f%s` output. */
export function parseGitLog(text: string, root: string): BriefCommit[] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.includes("\x1f"))
    .map((l): BriefCommit => {
      const [hash = "", t = "", ...rest] = l.split("\x1f");
      return { hash, t, subject: rest.join(" "), root };
    })
    .filter((c) => c.hash && !Number.isNaN(Date.parse(c.t)));
}
