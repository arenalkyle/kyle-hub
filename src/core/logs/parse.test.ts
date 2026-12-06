import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRedactor } from "../redact";
import { parseTranscriptLine, type ParseCtx, type ParseState } from "./parse";
import type { DerivedRecord, PriceTable } from "./types";

const FIXTURES = path.resolve(__dirname, "../../../test/fixtures/transcripts");
const PRICES: PriceTable = { "claude-test-1": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } };

function ctx(over: Partial<ParseCtx> = {}): ParseCtx {
  return { sessionId: "syn", cwd: "C:\\work\\demo", profile: "home", prices: PRICES, state: { pending: {} }, ...over };
}

describe("transcript parsing", () => {
  it("matches the golden derived records for the basic fixture", () => {
    const state: ParseState = { pending: {} };
    const c = ctx({ state });
    let skipped = 0;
    const out: DerivedRecord[] = [];
    for (const l of fs.readFileSync(path.join(FIXTURES, "session-basic.jsonl"), "utf8").split("\n").filter(Boolean)) {
      const recs = parseTranscriptLine(JSON.parse(l), c);
      if (recs === undefined) skipped++;
      else out.push(...recs);
    }
    const golden = JSON.parse(fs.readFileSync(path.join(FIXTURES, "session-basic.expected.json"), "utf8")) as { skipped: number; records: DerivedRecord[] };
    const red = makeRedactor({});
    expect(skipped).toBe(golden.skipped);
    expect(JSON.parse(red(JSON.stringify(out)))).toEqual(golden.records);
  });

  it("skips unknown record types instead of throwing", () => {
    expect(parseTranscriptLine({ type: "brand-new", timestamp: "2026-01-01T00:00:00.000Z" }, ctx())).toBeUndefined();
    expect(parseTranscriptLine("not an object", ctx())).toBeUndefined();
  });

  it("tolerates malformed message shapes", () => {
    expect(parseTranscriptLine({ type: "assistant", timestamp: "2026-01-01T00:00:00.000Z" }, ctx())).toEqual([]);
    expect(parseTranscriptLine({ type: "user", timestamp: "2026-01-01T00:00:00.000Z", message: { content: 5 } }, ctx())).toEqual([]);
  });

  it("emits usage once per message id", () => {
    const usage = { input_tokens: 1, output_tokens: 1 };
    const line = { type: "assistant", timestamp: "2026-01-01T00:00:00.000Z", message: { id: "m1", model: "claude-test-1", content: [{ type: "text", text: "a" }], usage } };
    const c = ctx();
    const first = parseTranscriptLine(line, c) ?? [];
    const second = parseTranscriptLine(line, c) ?? [];
    expect(first.filter((r) => r.type === "usage")).toHaveLength(1);
    expect(second.filter((r) => r.type === "usage")).toHaveLength(0);
  });

  it("omits the correction excerpt in the work profile", () => {
    const c = ctx({ profile: "work", state: { pending: {}, lastTool: "Bash" } });
    const recs = parseTranscriptLine({ type: "user", timestamp: "2026-01-01T00:00:00.000Z", message: { content: "use the other flag" } }, c) ?? [];
    expect(recs).toEqual([{ type: "user_correction", t: "2026-01-01T00:00:00.000Z", afterTool: "Bash" }]);
  });
});

describe("transcript search records (LOCK-65)", () => {
  const VAULT = "C:\\Vault";
  const CWD = "C:\\Vault\\proj";
  const call = (name: string, input: Record<string, unknown>, id = "tu1"): Record<string, unknown> => ({
    type: "assistant", timestamp: "2026-11-22T10:00:00.000Z", message: { id: `m-${id}`, model: "claude-test-1", content: [{ type: "tool_use", id, name, input }] },
  });
  const result = (content: unknown, id = "tu1", is_error = false): Record<string, unknown> => ({
    type: "user", timestamp: "2026-11-22T10:00:02.000Z", message: { content: [{ type: "tool_result", tool_use_id: id, is_error, ...(content === undefined ? {} : { content }) }] },
  });
  const run = (lines: Record<string, unknown>[], over: Partial<ParseCtx> = {}): DerivedRecord[] => {
    const c = ctx({ cwd: CWD, vaultRoot: VAULT, ...over });
    return lines.flatMap((l) => parseTranscriptLine(l, c) ?? []);
  };
  const searches = (recs: DerivedRecord[]): DerivedRecord[] => recs.filter((r) => r.type === "search");

  it("records a zero-hit Grep with its vault-relative root and pattern", () => {
    const recs = run([call("Grep", { pattern: "needle", path: "C:\\Vault\\proj\\src" }), result("No files found")]);
    expect(searches(recs)).toEqual([{ type: "search", t: "2026-11-22T10:00:02.000Z", tool: "Grep", root: "proj/src", vault: VAULT, pattern: "needle", hits: 0, durationMs: 2000 }]);
  });

  it("counts a many-hit Glob from its result header and defaults the root to the cwd", () => {
    const body = `Found 12 files\n${Array.from({ length: 12 }, (_, i) => `C:\\Vault\\proj\\f${i}.md`).join("\n")}`;
    const recs = run([call("Glob", { pattern: "**/*.md" }), result(body)]);
    expect(searches(recs)[0]).toMatchObject({ tool: "Glob", root: "proj", pattern: "**/*.md", hits: 12 });
    expect(JSON.stringify(recs)).not.toContain("f0.md");
  });

  it("counts array-shaped tool_result text", () => {
    const recs = run([call("Grep", { pattern: "x" }), result([{ type: "text", text: "a.md\nb.md" }])]);
    expect(searches(recs)[0]).toMatchObject({ root: "proj", hits: 2 });
  });

  it("drops a search whose root is outside the vault but keeps the tool_call", () => {
    const recs = run([call("Grep", { pattern: "x", path: "D:\\other" }), result("No files found")]);
    expect(searches(recs)).toEqual([]);
    expect(recs.some((r) => r.type === "tool_call" && r.tool === "Grep")).toBe(true);
  });

  it("drops every search when no vault root is configured", () => {
    const recs = run([call("Grep", { pattern: "x" }), result("No files found")], { vaultRoot: undefined });
    expect(searches(recs)).toEqual([]);
  });

  it("marks an old-format result without countable content as unknown hits", () => {
    const recs = run([call("Grep", { pattern: "x" }), result(undefined)]);
    const s = searches(recs)[0];
    expect(s).toBeDefined();
    expect(s).not.toHaveProperty("hits");
  });

  it("times a vault Read on its file_read record, with no content", () => {
    const recs = run([call("Read", { file_path: "C:\\Vault\\proj\\n.md" }), result("SECRET BODY")]);
    const reads = recs.filter((r) => r.type === "file_read");
    expect(reads).toEqual([{ type: "file_read", t: "2026-11-22T10:00:00.000Z", pathRel: "n.md", vault: VAULT, durationMs: 2000, resultTokens: 3, turn: 0 }]);
    expect(JSON.stringify(recs)).not.toContain("SECRET");
  });

  it("emits non-vault Reads at result time with size, flags ranged reads", () => {
    const body = "x".repeat(401);
    const recs = run([call("Read", { file_path: "D:/other/a.ts" }), result(body), call("Read", { file_path: "D:/other/b.ts", offset: 5, limit: 10 }, "tu2"), result("ab", "tu2")]);
    expect(recs.filter((r) => r.type === "file_read")).toEqual([
      { type: "file_read", t: "2026-11-22T10:00:00.000Z", pathRel: "<external>/a.ts", durationMs: 2000, resultTokens: 101, turn: 0 },
      { type: "file_read", t: "2026-11-22T10:00:00.000Z", pathRel: "<external>/b.ts", durationMs: 2000, resultTokens: 1, turn: 0, ranged: true },
    ]);
  });

  it("stores resultTokens and the turn index on tool_call", () => {
    const usageLine = { type: "assistant", timestamp: "2026-11-22T09:59:00.000Z", message: { id: "u1", model: "claude-test-1", content: [{ type: "text", text: "a" }], usage: { input_tokens: 1, output_tokens: 1 } } };
    const recs = run([usageLine, call("Bash", { command: "ls" }), result("12345678")]);
    expect(recs.find((r) => r.type === "tool_call")).toMatchObject({ resultTokens: 2, turn: 1 });
  });

  it("stores risk from the raw command and blocked on denied calls", () => {
    const recs = run([call("Bash", { command: "rm -rf build" }), result("Permission to use Bash has been denied.", "tu1", true), call("Bash", { command: "git status" }, "tu2"), result("ok", "tu2")]);
    const calls = recs.filter((r) => r.type === "tool_call");
    expect(calls[0]).toMatchObject({ risk: "destructive", blocked: true, cmdNorm: "rm build" });
    expect(calls[1]).not.toHaveProperty("risk");
    expect(calls[1]).not.toHaveProperty("blocked");
  });

  it("keeps a redacted, capped cmdRaw only on risky or blocked calls", () => {
    const long = `rm -rf ${"x".repeat(300)}`;
    const recs = run([call("Bash", { command: long }), result("ok"), call("Bash", { command: "git status" }, "tu2"), result("ok", "tu2")]);
    const calls = recs.filter((r) => r.type === "tool_call");
    expect((calls[0]?.cmdRaw as string).length).toBe(160);
    expect(calls[0]?.cmdRaw).toMatch(/^rm -rf x/);
    expect(calls[1]).not.toHaveProperty("cmdRaw");
  });

  it("scopes searches to whichever configured vault holds them", () => {
    const recs = run([call("Grep", { pattern: "x", path: "D:\\Work\\Brain" }), result("No files found")], { vaultRoot: [VAULT, "D:\\Work"], cwd: "D:\\Work" });
    expect(searches(recs)[0]).toMatchObject({ root: "Brain", vault: "D:\\Work", hits: 0 });
  });

  it("emits no search record for a failed search", () => {
    const recs = run([call("Grep", { pattern: "[" }), result("bad regex", "tu1", true)]);
    expect(searches(recs)).toEqual([]);
  });
});
