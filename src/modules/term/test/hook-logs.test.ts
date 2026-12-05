import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ServiceRegistry, type BrainAccessEvent } from "../../../core";
import { FileLogService } from "../../../core/logs/service";
import { agentContextFromHook, forwardHookToLogs } from "../src/hook-logs";
import type { HookMessage } from "../src/hook-server";

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "kh-hooklogs-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const msg = (): HookMessage => ({
  session: "sess-1",
  event: "PostToolUse",
  payload: { cwd: path.join(root, "repo") },
  env: { KH_TICKET: "LOCK-50", KH_RUN: "run-7" },
});

describe("forwardHookToLogs", () => {
  it("lands the hook event in the profile hooks spool", () => {
    const services = new ServiceRegistry();
    services.register("logs", new FileLogService({ dataRoot: (p) => path.join(root, "data", p), repoMap: [], projectsDir: root }));
    forwardHookToLogs(services, msg());
    const dir = path.join(root, "data", "home", "hooks");
    const files = fs.readdirSync(dir);
    expect(files).toHaveLength(1);
    const line = JSON.parse(fs.readFileSync(path.join(dir, files[0] ?? ""), "utf8").trim()) as Record<string, unknown>;
    expect(line).toMatchObject({ sessionId: "sess-1", name: "PostToolUse", ticketId: "LOCK-50", runId: "run-7" });
  });

  it("emits subagent start and stop with the parent session and sub-agent id", () => {
    const seen: unknown[] = [];
    const emitSubagent = (e: unknown): void => void seen.push(e);
    const base = { session: "sess-1", payload: { agent_id: "ag-1", agent_type: "Explore" } };
    forwardHookToLogs(new ServiceRegistry(), { ...base, event: "SubagentStart" }, { emitSubagent });
    forwardHookToLogs(new ServiceRegistry(), { ...base, event: "SubagentStop" }, { emitSubagent });
    forwardHookToLogs(new ServiceRegistry(), { ...base, event: "PostToolUse" }, { emitSubagent });
    expect(seen).toEqual([
      { kind: "started", sessionId: "sess-1", agentId: "ag-1", agentType: "Explore" },
      { kind: "ended", sessionId: "sess-1", agentId: "ag-1", agentType: "Explore" },
    ]);
  });

  it("is a no-op and does not throw when the logs service is absent", () => {
    const services = new ServiceRegistry();
    expect(() => forwardHookToLogs(services, msg())).not.toThrow();
    expect(fs.existsSync(path.join(root, "data"))).toBe(false);
  });

  it("swallows a failing logs service", () => {
    const broken = { get: (): never => { throw new Error("boom"); } } as unknown as ServiceRegistry;
    expect(() => forwardHookToLogs(broken, msg())).not.toThrow();
  });
});

describe("forwardHookToLogs access capture", () => {
  const vault = () => path.join(root, "vault");
  const setup = () => {
    const services = new ServiceRegistry();
    services.register("logs", new FileLogService({ dataRoot: (p) => path.join(root, "data", p), repoMap: [], projectsDir: root }));
    const events: BrainAccessEvent[] = [];
    return { services, events, opts: { vaultRoot: vault(), emitAccess: (e: BrainAccessEvent) => events.push(e), now: () => new Date("2026-01-02T03:04:05.000Z") } };
  };
  const spool = (): Array<Record<string, unknown>> => {
    const dir = path.join(root, "data", "home", "hooks");
    const f = fs.readdirSync(dir)[0] ?? "";
    return fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  const grep = (extra: Record<string, unknown> = {}): HookMessage => ({
    session: "term-1", event: "PostToolUse",
    payload: { cwd: vault(), tool_name: "Grep", tool_input: { pattern: "foo", path: path.join(vault(), "Brain") }, tool_response: { numFiles: 4 }, ...extra },
  });

  it("emits brain:access and spools path/pattern/hits", () => {
    const { services, events, opts } = setup();
    forwardHookToLogs(services, grep(), opts);
    expect(events).toEqual([{ t: "2026-01-02T03:04:05.000Z", sessionId: "term-1", kind: "search", cwd: vault(), pattern: "foo", hits: 4 }]);
    expect(spool()[0]?.access).toEqual({ kind: "search", root: "Brain", pattern: "foo", hits: 4, vault: expect.any(String) });
  });

  it("drops access outside the vault root but keeps the plain hook record", () => {
    const { services, events, opts } = setup();
    forwardHookToLogs(services, grep({ cwd: path.join(root, "repo"), tool_input: { pattern: "x", path: path.join(root, "repo") } }), opts);
    expect(events).toEqual([]);
    expect(spool()[0]?.access).toBeUndefined();
  });

  it("links sub-agent records to the parent session", () => {
    const { services, events, opts } = setup();
    forwardHookToLogs(services, grep({ agent_id: "ag-9", agent_type: "Explore" }), opts);
    forwardHookToLogs(services, { session: "term-1", event: "SubagentStart", payload: { cwd: vault(), agent_id: "ag-9", agent_type: "Explore" } }, opts);
    expect(events[0]).toMatchObject({ sessionId: "ag-9", parentSessionId: "term-1", agentType: "Explore" });
    for (const r of spool()) expect(r).toMatchObject({ sessionId: "ag-9", parentSessionId: "term-1", agentType: "Explore" });
  });
});

describe("agentContextFromHook", () => {
  it("maps top-level SessionStart, SessionEnd and Stop to context signals", () => {
    expect(agentContextFromHook("SessionStart", { session_id: "c-1", source: "clear" }, "t-1")).toEqual({ kind: "started", sessionId: "t-1", claudeSessionId: "c-1", source: "clear" });
    expect(agentContextFromHook("SessionStart", { session_id: "c-1" }, "t-1")).toEqual({ kind: "started", sessionId: "t-1", claudeSessionId: "c-1" });
    expect(agentContextFromHook("SessionEnd", { session_id: "c-1", reason: "logout" }, "t-1")).toEqual({ kind: "ended", sessionId: "t-1", claudeSessionId: "c-1", reason: "logout" });
    expect(agentContextFromHook("SessionEnd", {}, "t-1")).toEqual({ kind: "ended", sessionId: "t-1" });
    expect(agentContextFromHook("Stop", { session_id: "c-1" }, "t-1")).toEqual({ kind: "turn-finished", sessionId: "t-1", claudeSessionId: "c-1" });
  });

  it("skips compact starts, sub-agent payloads and unrelated hooks", () => {
    expect(agentContextFromHook("SessionStart", { session_id: "c-1", source: "compact" }, "t-1")).toBeNull();
    expect(agentContextFromHook("Stop", { session_id: "c-1", agent_id: "ag-1" }, "t-1")).toBeNull();
    expect(agentContextFromHook("SessionEnd", { agent_id: "ag-1" }, "t-1")).toBeNull();
    expect(agentContextFromHook("PostToolUse", { session_id: "c-1" }, "t-1")).toBeNull();
  });

  it("forwards signals through forwardHookToLogs only for top-level sessions", () => {
    const seen: unknown[] = [];
    const emitAgentContext = (e: unknown): void => void seen.push(e);
    forwardHookToLogs(new ServiceRegistry(), { session: "t-1", event: "Stop", payload: { session_id: "c-1" } }, { emitAgentContext });
    forwardHookToLogs(new ServiceRegistry(), { session: "t-1", event: "Stop", payload: { session_id: "c-1", agent_id: "ag-1" } }, { emitAgentContext });
    expect(seen).toEqual([{ kind: "turn-finished", sessionId: "t-1", claudeSessionId: "c-1" }]);
  });
});
