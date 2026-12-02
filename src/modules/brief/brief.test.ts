import { describe, expect, it } from "vitest";
import { briefWindow } from "../../core/domain/brief";
import type { LogService, TicketService } from "../../core/services";
import type { DerivedRecord, RunIndexEntry } from "../../core/logs/types";
import { gatherBrief, type GitRunner } from "./gather";

const w = briefWindow("2026-12-01", "America/Chicago"); // covers Monday 2026-11-30 (06:00Z → next 06:00Z)

const entry = (runId: string, start: string, end: string): RunIndexEntry => ({ runId, sessionId: runId, profile: "home", start, end, durationMs: Date.parse(end) - Date.parse(start), costUsd: 1, toolCalls: 3, errors: 0, denials: 0, ticketId: "TIX-1", repo: "kh" });

const records: Record<string, DerivedRecord[]> = {
  in: [
    { type: "run", t: "2026-11-30T15:00:00Z", cwd: "/r/kh/sub" },
    { type: "file_write", t: "2026-11-30T15:10:00Z", pathRel: "b.ts" },
    { type: "file_write", t: "2026-11-30T15:11:00Z", pathRel: "a.ts" },
    { type: "file_write", t: "2026-11-30T15:12:00Z", pathRel: "b.ts" },
  ],
};

const logs = {
  ingest: async () => ({ runsUpdated: 0, records: 0, skipped: 0 }),
  runs: async () => [entry("old", "2026-11-28T15:00:00Z", "2026-11-28T16:00:00Z"), entry("in", "2026-11-30T15:00:00Z", "2026-11-30T16:00:00Z"), entry("late", "2026-12-01T15:00:00Z", "2026-12-01T16:00:00Z")],
  records: async function* (id: string) {
    yield* records[id] ?? [];
  },
} as unknown as LogService;

const tickets = {
  get: (id: string) => (id === "TIX-1" ? { title: "Do it" } : undefined),
  list: () => [
    { id: "TIX-1", title: "Do it", status: "Done", created: "2026-11-20T10:00:00", feed: [{ type: "event", author: "a", time: "2026-11-30 10:00", text: "status → Done" }, { type: "event", author: "a", time: "2026-11-25 10:00", text: "old" }] },
    { id: "TIX-2", title: "Quiet", status: "Todo", created: "2026-11-01T10:00:00", feed: [] },
  ],
} as unknown as TicketService;

const git: GitRunner = async (args, cwd) => {
  if (args[0] === "rev-parse") return cwd.startsWith("/r/kh") ? "/r/kh\n" : undefined;
  return "c1\x1f2026-11-30T09:30:00-06:00\x1ffeat: one\nc0\x1f2026-11-29T09:30:00-06:00\x1foutside\n";
};

describe("gatherBrief", () => {
  it("collects overlapping runs, their files and root, commits in the window, and ticket activity", async () => {
    process.env.TZ = "America/Chicago";
    const d = await gatherBrief(w, { logs, tickets, profile: "home", repoPaths: ["/r/kh", "/elsewhere"], git });
    expect(d.runs.map((r) => r.runId)).toEqual(["in"]);
    expect(d.runs[0]).toMatchObject({ root: "/r/kh", cwd: "/r/kh/sub", ticketTitle: "Do it", filesChanged: ["a.ts", "b.ts"] });
    expect(d.commits.map((c) => c.hash)).toEqual(["c1"]);
    expect(d.tickets.map((t) => t.id)).toEqual(["TIX-1"]);
    expect(d.tickets[0]?.entries).toEqual([{ t: "2026-11-30 10:00", text: "status → Done" }]);
  });
});
