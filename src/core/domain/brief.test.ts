import { describe, expect, it } from "vitest";
import { attributeCommits, briefDue, briefWindow, parseGitLog, renderBrief, zonedMidnight, type BriefRun } from "./brief";

const TZ = "America/Chicago";
// 2026-11-30 is a Monday. Central is UTC-6 in winter.
const at = (iso: string): Date => new Date(iso);

describe("briefDue", () => {
  it("is due on a weekday at or after 08:00 Central", () => {
    expect(briefDue(at("2026-11-30T14:00:00Z"), TZ, 8, undefined)).toBe("2026-11-30");
    expect(briefDue(at("2026-11-30T13:59:00Z"), TZ, 8, undefined)).toBeUndefined();
  });
  it("stays due until acknowledged that day", () => {
    expect(briefDue(at("2026-11-30T23:00:00Z"), TZ, 8, "2026-11-27")).toBe("2026-11-30");
    expect(briefDue(at("2026-11-30T23:00:00Z"), TZ, 8, "2026-11-30")).toBeUndefined();
  });
  it("uses the Central date, not UTC (Monday 20:00 Central is Tuesday UTC)", () => {
    expect(briefDue(at("2026-12-01T02:00:00Z"), TZ, 8, undefined)).toBe("2026-11-30");
  });
  it("never fires on weekends", () => {
    expect(briefDue(at("2026-11-28T18:00:00Z"), TZ, 8, undefined)).toBeUndefined();
    expect(briefDue(at("2026-11-29T18:00:00Z"), TZ, 8, undefined)).toBeUndefined();
  });
});

describe("briefWindow", () => {
  it("Monday covers Friday through Sunday", () => {
    const w = briefWindow("2026-11-30", TZ);
    expect(w.firstDay).toBe("2026-11-27");
    expect(w.lastDay).toBe("2026-11-29");
    expect(w.from.toISOString()).toBe("2026-11-27T06:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-11-30T06:00:00.000Z");
  });
  it("Tuesday covers Monday only", () => {
    const w = briefWindow("2026-12-01", TZ);
    expect([w.firstDay, w.lastDay]).toEqual(["2026-11-30", "2026-11-30"]);
  });
  it("handles DST (CDT is UTC-5)", () => {
    expect(zonedMidnight("2026-07-01", TZ).toISOString()).toBe("2026-07-01T05:00:00.000Z");
    expect(zonedMidnight("2026-03-09", TZ).toISOString()).toBe("2026-03-09T05:00:00.000Z");
  });
});

const run = (over: Partial<BriefRun>): BriefRun => ({ runId: "r", start: "2026-11-27T15:00:00Z", end: "2026-11-27T16:00:00Z", durationMs: 3_600_000, costUsd: 1.5, errors: 0, filesChanged: [], ...over });

describe("attributeCommits", () => {
  it("gives a commit to the session in the same repo whose span holds it", () => {
    const runs = [run({ runId: "a", root: "C:/r/one" }), run({ runId: "b", root: "C:/r/two" })];
    const c = [
      { hash: "1", t: "2026-11-27T15:30:00Z", subject: "x", root: "c:\\r\\two" },
      { hash: "2", t: "2026-11-27T19:00:00Z", subject: "y", root: "C:/r/one" },
    ];
    const { byRun, other } = attributeCommits(runs, c);
    expect(byRun[1]?.map((x) => x.hash)).toEqual(["1"]);
    expect(other.map((x) => x.hash)).toEqual(["2"]);
  });
});

describe("renderBrief", () => {
  it("lists sessions, commits and tickets", () => {
    const md = renderBrief({
      window: briefWindow("2026-11-30", TZ),
      tz: TZ,
      runs: [run({ repo: "kyle-hub", root: "/r/kh", ticketId: "TIX-3", ticketTitle: "Fix it", filesChanged: ["a.ts"] })],
      commits: [{ hash: "abc123", t: "2026-11-27T15:40:00Z", subject: "feat: thing", root: "/r/kh" }],
      tickets: [{ id: "TIX-3", title: "Fix it", status: "Done", created: false, entries: [{ t: "2026-11-27 09:41", text: "status → Done" }] }],
    });
    expect(md).toContain("# Morning brief: Monday, Nov 30");
    expect(md).toContain("Covers Friday, Nov 27 to Sunday, Nov 29");
    expect(md).toContain("**1 session · 1h 00m · $1.50 · 1 commit · 1 ticket touched**");
    expect(md).toContain("## kyle-hub");
    expect(md).toContain("*1 session · 1h 00m · $1.50 · 1 commit*");
    expect(md).toContain("- Fri 09:00–10:00 (1h 00m) · $1.50 · TIX-3 Fix it · 1 commit");
    expect(md).toContain("- `abc123` feat: thing (Fri 09:40)");
    expect(md).toContain("**Files changed (1):** `a.ts`");
    expect(md).toContain("- **TIX-3** Fix it: now *Done*");
    expect(md).toContain("  - 11-27 09:41 status → Done");
    expect(md).not.toContain("Other ticket activity");
  });
  it("puts every session, commit and file of one project in one section", () => {
    const md = renderBrief({
      window: briefWindow("2026-12-02", TZ),
      tz: TZ,
      runs: [
        run({ runId: "r1", repo: "kyle-hub", root: "/r/kh", start: "2026-12-01T15:00:00Z", end: "2026-12-01T16:00:00Z", filesChanged: ["a.ts"] }),
        run({ runId: "r2", repo: "kyle-hub", root: "/r/kh", start: "2026-12-01T18:00:00Z", end: "2026-12-01T19:00:00Z", filesChanged: ["a.ts", "b.ts"] }),
      ],
      commits: [
        { hash: "c1", t: "2026-12-01T15:30:00Z", subject: "feat: one", root: "/r/kh" },
        { hash: "c2", t: "2026-12-01T22:00:00Z", subject: "fix: later", root: "/r/kh" },
        { hash: "c3", t: "2026-12-01T22:00:00Z", subject: "docs: elsewhere", root: "/r/other" },
      ],
      tickets: [{ id: "TIX-9", title: "Loose", status: "Todo", created: true, entries: [] }],
    });
    expect(md.match(/^## kyle-hub$/gm)).toHaveLength(1);
    expect(md).toContain("*2 sessions · 2h 00m · $3.00 · 2 commits*");
    expect(md).toContain("- `c2` fix: later (16:00)");
    expect(md).toContain("**Files changed (2):** `a.ts`, `b.ts`");
    expect(md).toContain("## other");
    expect(md).toContain("*1 commit · no sessions*");
    expect(md.indexOf("## kyle-hub")).toBeLessThan(md.indexOf("## other"));
    expect(md).toContain("## Other ticket activity");
    expect(md).toContain("- **TIX-9** Loose: now *Todo* (new)");
  });
  it("says so when the days were quiet", () => {
    const md = renderBrief({ window: briefWindow("2026-12-01", TZ), tz: TZ, runs: [], commits: [], tickets: [] });
    expect(md).toContain("No Claude sessions or commits.");
    expect(md).toContain("No ticket activity.");
  });
});

describe("parseGitLog", () => {
  it("splits unit-separated fields", () => {
    expect(parseGitLog("ab12\x1f2026-11-27T10:00:00-06:00\x1ffix: a\n\n", "/r")).toEqual([{ hash: "ab12", t: "2026-11-27T10:00:00-06:00", subject: "fix: a", root: "/r" }]);
  });
});
