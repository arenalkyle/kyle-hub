import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue, StatusDef } from "../../../core/domain/types";
import type { DerivedRecord, RunIndexEntry } from "../../../core/logs/types";
import type { TicketService } from "../../../core/services";
import { resolveRetroConfig } from "../retro/config";
import { detect } from "../retro/detect";
import { commandPrefix, isNoiseSignature } from "../retro/detectors/repeatedError";
import type { LlmRunner } from "../retro/llm";
import { isNoiseCluster, noteName, notePath, renderNote } from "../retro/report";
import { performRetro, type RetroDeps } from "../retro/run";
import { DEFAULT_RETRO_SETTINGS } from "../retro/settings";
import { readRetroState } from "../retro/state";
import type { LogReader } from "../retro/types";

const STATUSES = [{ name: "Triage", category: "triage" }, { name: "Todo", category: "unstarted" }, { name: "Done", category: "completed" }] as unknown as StatusDef[];
const cfg = resolveRetroConfig({});
let root: string;
const saved = { la: process.env.LOCALAPPDATA, up: process.env.USERPROFILE };
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "kh-retro-note-"));
  process.env.LOCALAPPDATA = root;
  process.env.USERPROFILE = root;
});
afterEach(() => {
  process.env.LOCALAPPDATA = saved.la;
  process.env.USERPROFILE = saved.up;
  fs.rmSync(root, { recursive: true, force: true });
});

const run = (n: number, start: string, extra: Partial<RunIndexEntry> = {}): RunIndexEntry => ({
  runId: `r-${n}`, sessionId: `s-${n}`, profile: "home", start, durationMs: 60_000, costUsd: 0, toolCalls: 0, errors: 0, denials: 0, repo: "kyle", ...extra,
});
const err = (t: string, extra: Record<string, unknown>): DerivedRecord => ({ type: "error", t, tool: "Bash", ...extra });

/** n runs, each with one failing `cmdNorm` and message. */
function fixture(n: number, cmdNorm: string | undefined, sigText: string, startDay = 1) {
  const runs: RunIndexEntry[] = [];
  const records: Record<string, DerivedRecord[]> = {};
  for (let i = 0; i < n; i++) {
    const t = `2026-11-${String(startDay + i).padStart(2, "0")}T10:00:00Z`;
    runs.push(run(startDay * 100 + i, t, { costUsd: i + 1 }));
    records[`r-${startDay * 100 + i}`] = [err(t, { sigText, ...(cmdNorm !== undefined ? { cmdNorm } : {}) })];
  }
  return { runs, records };
}

function reader(runs: RunIndexEntry[], records: Record<string, DerivedRecord[]>) {
  const r: LogReader & { ingests: number } = {
    ingests: 0,
    runs: async () => runs,
    records: async function* (id: string) {
      for (const x of records[id] ?? []) yield x;
    },
    ingest: async () => {
      r.ingests++;
    },
  };
  return r;
}

function fakeTickets() {
  const issues: Issue[] = [];
  const log: string[] = [];
  const svc = {
    list: () => issues,
    get: (id: string) => issues.find((i) => i.id === id),
    statuses: () => STATUSES,
    userName: () => "me",
    create: async (input: Partial<Issue>) => {
      const issue = { id: `T-${issues.length + 1}`, status: "Triage", tags: [], source: "agent:retro", feed: [], ...input } as unknown as Issue;
      issues.push(issue);
      return issue;
    },
    update: async (id: string, patch: Partial<Issue>) => Object.assign(issues.find((i) => i.id === id)!, patch),
    comment: async (id: string, body: string) => {
      log.push(`${id}: ${body}`);
      return issues.find((i) => i.id === id)!;
    },
  } as unknown as TicketService;
  return { svc, issues, log };
}

const ctx = { claudeHome: "X", repoPath: () => undefined, readFile: () => undefined };
const NOW = new Date(2026, 11, 5, 17, 30);

function deps(logs: LogReader, tickets: TicketService, extra: Partial<RetroDeps> = {}): RetroDeps & { notes: Record<string, string> } {
  const notes: Record<string, string> = {};
  return {
    logs, tickets, config: cfg, settings: { ...DEFAULT_RETRO_SETTINGS }, ctx, profiles: ["home"],
    stateFile: () => path.join(root, "retro.json"),
    brainFolder: () => "Brain",
    writeNote: (rel, md) => void (notes[rel] = md),
    now: () => NOW,
    notes,
    ...extra,
  };
}
const ruleRunner = (text = "Run `npm test` from the package root, not the repo root."): LlmRunner => ({ run: vi.fn(async () => ({ text, costUsd: 0.01 })) });

describe("command-based clustering", () => {
  it("prefixes the failing command (binary plus plain subcommand)", () => {
    expect(commandPrefix("npm test <path>")).toBe("npm test");
    expect(commandPrefix("git push ; echo <str>")).toBe("git push");
    expect(commandPrefix("rtk <path>")).toBe("rtk");
    expect(commandPrefix(undefined)).toBeUndefined();
  });

  it("splits clusters by command, then by message", () => {
    const a = fixture(3, "npm test <path>", "ENOENT <path>", 1);
    const b = fixture(3, "git push origin", "ENOENT <path>", 10);
    const c = fixture(3, "npm test", "Cannot find module", 20);
    const runs = [...a.runs, ...b.runs, ...c.runs];
    const records = { ...a.records, ...b.records, ...c.records };
    const res = detect({ runs, records: new Map(Object.entries(records)), config: cfg });
    expect(res.clusters.map((x) => x.signature).sort()).toEqual([
      "err:Bash:cmd=git push:ENOENT <path>",
      "err:Bash:cmd=npm test:Cannot find module",
      "err:Bash:cmd=npm test:ENOENT <path>",
    ]);
  });

  it("noise: no command and only an exit code; never a ticket", async () => {
    expect(isNoiseSignature("err:Bash:Exit code <num>")).toBe(true);
    expect(isNoiseSignature("err:Bash:")).toBe(true);
    expect(isNoiseSignature("err:Bash:cmd=npm test:Exit code <num>")).toBe(false);
    expect(isNoiseSignature("err:Bash:ENOENT <path>")).toBe(false);
    const { runs, records } = fixture(4, undefined, "Exit code <num>");
    const { svc, issues } = fakeTickets();
    const runner = ruleRunner();
    const d = deps(reader(runs, records), svc, { runner: () => runner });
    const r = await performRetro(d);
    expect(issues).toEqual([]);
    expect(runner.run).not.toHaveBeenCalled();
    expect(r.clusters).toBe(1);
    expect(Object.values(d.notes)[0]).toMatch(/## Noise\n\nSkipped 1 cluster/);
  });
});

describe("retro note", () => {
  it("names and places the note by local time", () => {
    expect(noteName(NOW)).toBe("2026-12-05-1730");
    expect(notePath("Brain/", NOW)).toBe("Brain/retros/2026-12-05-1730.md");
  });

  it("renders the fixed sections", () => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const res = detect({ runs, records: new Map(Object.entries(records)), config: cfg });
    const md = renderNote({ now: NOW, windowStart: "2026-11-01T00:00:00Z", runs, clusters: res.clusters, suggestions: [{ text: "Fix it", ticketId: "T-9" }] });
    expect(md).toContain("type: retro");
    expect(md).toContain("runs: 4");
    expect(md).toContain("cost_usd: 10.00");
    for (const h of ["## Summary", "## Repeat offenders", "## Cost outliers", "## Suggestions", "## Noise"]) expect(md).toContain(h);
    expect(md).toContain("`npm test` fails (Bash): 4x, \"ENOENT <path>\"");
    expect(md).toContain("- `r-103`: $4.00, 1 min, kyle");
    expect(md).toContain("- Fix it ([[T-9]])");
    expect(res.clusters.some(isNoiseCluster)).toBe(false);
  });

  it("writes the note, records its path in state and on the result", async () => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const { svc } = fakeTickets();
    const d = deps(reader(runs, records), svc);
    const r = await performRetro(d);
    expect(r.notePath).toBe("Brain/retros/2026-12-05-1730.md");
    expect(d.notes[r.notePath!]).toContain("## Repeat offenders");
    expect(readRetroState(path.join(root, "retro.json")).history[0]!.note).toBe(r.notePath);
  });
});

describe("tickets only when actionable", () => {
  it("files a ticket with command, evidence, count, Proposed rule and note link when the LLM drafts a rule", async () => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const { svc, issues } = fakeTickets();
    const r = await performRetro(deps(reader(runs, records), svc, { runner: () => ruleRunner() }));
    expect(r.created).toHaveLength(1);
    const t = issues[0]!;
    expect(t.fingerprint).toBe("retro:err:Bash:cmd=npm test:ENOENT <path>");
    expect(t.description).toContain("Failing command: `npm test` (Bash)");
    expect(t.description).toContain("Seen 4x (latest window: 4x across 4 sessions");
    expect(t.description).toMatch(/- `r-10\d`: `npm test` -> ENOENT <path>/);
    expect(t.description).toContain("## Proposed rule\n\nRun `npm test` from the package root");
    expect(t.description).toContain("Retro note: [[2026-12-05-1730]]");
  });

  it.each([
    ["the LLM replies NONE", () => ruleRunner("NONE")],
    ["the LLM fails", () => ({ run: async () => Promise.reject(new Error("offline")) }) as LlmRunner],
  ])("files no ticket when %s; the cluster goes to Suggestions", async (_n, mk) => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const { svc, issues } = fakeTickets();
    const d = deps(reader(runs, records), svc, { runner: mk });
    await performRetro(d);
    expect(issues).toEqual([]);
    expect(Object.values(d.notes)[0]).toMatch(/## Suggestions\n\n- `npm test` fails \(Bash\), 4x: needs a rule/);
  });

  it("files no ticket without a runner or with drafting off", async () => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const a = fakeTickets();
    await performRetro(deps(reader(runs, records), a.svc));
    const b = fakeTickets();
    await performRetro(deps(reader(runs, records), b.svc, { runner: () => ruleRunner(), settings: { ...DEFAULT_RETRO_SETTINGS, allowDraftRule: false } }));
    expect(a.issues).toEqual([]);
    expect(b.issues).toEqual([]);
  });

  it("dedupes by fingerprint: an open ticket is updated, a closed one is not", async () => {
    const { svc, issues, log } = fakeTickets();
    const first = fixture(4, "npm test", "ENOENT <path>", 1);
    await performRetro(deps(reader(first.runs, first.records), svc, { runner: () => ruleRunner() }));
    const second = fixture(3, "npm test", "ENOENT <path>", 10);
    const r2 = await performRetro(deps(reader(second.runs, second.records), svc, { runner: () => ruleRunner("Another rule."), stateFile: () => path.join(root, "retro2.json") }));
    expect(issues).toHaveLength(1);
    expect(r2.created).toEqual([]);
    expect(r2.seenAgain).toEqual(["T-1"]);
    expect(issues[0]!.description).toContain("Seen 7x (latest window: 3x");
    expect(issues[0]!.description).toContain("## Proposed rule\n\nRun `npm test`"); // the rule outside the markers is kept
    expect(log.some((l) => l.startsWith("T-1: Seen again: 3x"))).toBe(true);

    issues[0]!.status = "Done";
    const third = fixture(3, "npm test", "ENOENT <path>", 20);
    await performRetro(deps(reader(third.runs, third.records), svc, { runner: () => ruleRunner(), stateFile: () => path.join(root, "retro3.json") }));
    expect(issues).toHaveLength(2);
  });
});

describe("ingest and no new runs", () => {
  it("ingests first; with nothing new it reports since the last retro and writes no note", async () => {
    const { runs, records } = fixture(4, "npm test", "ENOENT <path>");
    const logs = reader(runs, records);
    const { svc } = fakeTickets();
    const d1 = deps(logs, svc);
    await performRetro(d1);
    expect(logs.ingests).toBe(1);
    const d2 = deps(logs, svc, { now: () => new Date(2026, 11, 6, 9, 0) });
    const r2 = await performRetro(d2);
    expect(logs.ingests).toBe(2);
    expect(r2.noNewRuns).toEqual({ since: NOW.toISOString() });
    expect(r2.notePath).toBeUndefined();
    expect(Object.keys(d2.notes)).toEqual([]);
    expect(readRetroState(path.join(root, "retro.json")).history).toHaveLength(1);
  });
});
