import { execFile } from "node:child_process";
import type { LogService, TicketService } from "../../core/services";
import type { Profile } from "../../core/logs/types";
import { parseGitLog, parseLocalTime, type BriefCommit, type BriefRun, type BriefTicket, type BriefWindow } from "../../core/domain/brief";

export type GitRunner = (args: string[], cwd: string) => Promise<string | undefined>;

/** `git` in `cwd`; undefined on any failure (not a repo, no git, missing folder). */
export const realGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    execFile("git", args, { cwd, windowsHide: true, timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? undefined : stdout.toString()));
  });

export interface GatherDeps {
  logs?: LogService;
  tickets?: TicketService;
  profile: Profile;
  /** Repo-map folders, also scanned for commits made outside a Claude session. */
  repoPaths: string[];
  git: GitRunner;
}

const DAY_MS = 86_400_000;
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

export async function gatherBrief(w: BriefWindow, deps: GatherDeps): Promise<{ runs: BriefRun[]; commits: BriefCommit[]; tickets: BriefTicket[] }> {
  const from = w.from.getTime();
  const to = w.to.getTime();
  const rootCache = new Map<string, Promise<string | undefined>>();
  const rootOf = (cwd: string): Promise<string | undefined> => {
    let p = rootCache.get(cwd);
    if (!p) {
      p = deps.git(["rev-parse", "--show-toplevel"], cwd).then((o) => str(o?.trim()));
      rootCache.set(cwd, p);
    }
    return p;
  };

  const runs: BriefRun[] = [];
  if (deps.logs) {
    await deps.logs.ingest().catch(() => undefined);
    const entries = await deps.logs.runs({ since: new Date(from - DAY_MS).toISOString(), profile: deps.profile }).catch(() => []);
    for (const e of entries) {
      const s = Date.parse(e.start);
      const end = Date.parse(e.end ?? e.start);
      if (!(s < to && end >= from)) continue;
      let cwd: string | undefined;
      const files = new Set<string>();
      for await (const r of deps.logs.records(e.runId)) {
        if (r.type === "run") cwd = str(r.cwd) ?? cwd;
        else if (r.type === "file_write" && str(r.pathRel)) files.add(r.pathRel as string);
      }
      const ticket = e.ticketId ? deps.tickets?.get(e.ticketId) : undefined;
      runs.push({
        runId: e.runId,
        start: e.start,
        end: e.end,
        durationMs: e.durationMs,
        costUsd: e.costUsd,
        repo: e.repo,
        cwd,
        root: cwd ? await rootOf(cwd) : undefined,
        ticketId: e.ticketId,
        ticketTitle: ticket?.title,
        outcome: e.outcome,
        errors: e.errors,
        filesChanged: [...files].sort(),
      });
    }
  }

  const roots = new Set<string>();
  for (const r of runs) if (r.root) roots.add(r.root);
  for (const p of deps.repoPaths) {
    const root = await rootOf(p);
    if (root) roots.add(root);
  }
  const commits: BriefCommit[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const out = await deps.git(["log", "--branches", "--no-merges", `--since=${w.from.toISOString()}`, `--until=${w.to.toISOString()}`, "--format=%h%x1f%cI%x1f%s"], root);
    for (const c of parseGitLog(out ?? "", root)) {
      const t = Date.parse(c.t);
      if (t < from || t >= to || seen.has(`${root}|${c.hash}`)) continue;
      seen.add(`${root}|${c.hash}`);
      commits.push(c);
    }
  }

  const tickets: BriefTicket[] = [];
  const inWindow = (s: string | undefined): boolean => {
    if (!s) return false;
    const t = parseLocalTime(s);
    return t >= from && t < to;
  };
  for (const issue of deps.tickets?.list() ?? []) {
    const entries = issue.feed
      .filter((f) => inWindow(f.time))
      .map((f) => ({ t: f.time, text: f.type === "comment" ? `${f.author} commented: ${f.body.split(/\r?\n/).find((l) => l.trim()) ?? ""}` : f.text }));
    const created = inWindow(issue.created);
    if (entries.length === 0 && !created) continue;
    tickets.push({ id: issue.id, title: issue.title, status: issue.status, created, entries });
  }
  return { runs, commits, tickets };
}
