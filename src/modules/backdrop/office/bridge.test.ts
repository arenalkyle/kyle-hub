import { describe, expect, it } from "vitest";
import type { SessionInfo, SessionState } from "../../../core";
import { activityOf, createOfficeBridge, isLiveClaude, type SimPort } from "./bridge";

function fakeSim() {
  const calls: { fn: string; arg: unknown }[] = [];
  const rec =
    (fn: string) =>
    (arg: unknown): void => {
      calls.push({ fn, arg });
    };
  const sim: SimPort = {
    contextStarted: rec("contextStarted") as SimPort["contextStarted"],
    contextEnded: rec("contextEnded") as SimPort["contextEnded"],
    setActivity: rec("setActivity") as SimPort["setActivity"],
    access: rec("access") as SimPort["access"],
    subagentStarted: rec("subagentStarted") as SimPort["subagentStarted"],
    subagentEnded: rec("subagentEnded") as SimPort["subagentEnded"],
  };
  return { sim, calls };
}

const info = (id: string, state: SessionState = "idle", kind: SessionInfo["kind"] = "claude", extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  kind,
  title: `title-${id}`,
  cwd: "/",
  state,
  ...extra,
});

describe("activityOf", () => {
  it("maps working and needs-input, everything else is idle", () => {
    expect(activityOf("working")).toBe("working");
    expect(activityOf("needs-input")).toBe("needs-input");
    expect(activityOf("idle")).toBe("idle");
    expect(activityOf("finished")).toBe("idle");
    expect(activityOf("exited")).toBe("idle");
  });
});

describe("isLiveClaude", () => {
  it("accepts live claude panes only", () => {
    expect(isLiveClaude(info("a"))).toBe(true);
    expect(isLiveClaude(info("a", "exited"))).toBe(false);
    expect(isLiveClaude(info("a", "idle", "shell"))).toBe(false);
    expect(isLiveClaude(undefined)).toBe(false);
  });
});

describe("createOfficeBridge", () => {
  it("seeds live claude panes with their activity and skips the rest", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.seed([info("a", "working"), info("b", "exited"), info("c", "idle", "shell"), info("d", "needs-input")]);
    expect(calls).toEqual([
      { fn: "contextStarted", arg: { id: "a", name: "a", seeded: true } },
      { fn: "setActivity", arg: { id: "a", activity: "working" } },
      { fn: "contextStarted", arg: { id: "d", name: "d", seeded: true } },
      { fn: "setActivity", arg: { id: "d", activity: "needs-input" } },
    ]);
  });

  it("uses the session title and colour for the name tag and pane colour", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, (id) => info(id, "idle", "claude", { color: "#123456" }));
    bridge.contextStarted("a");
    expect(calls[0]).toEqual({ fn: "contextStarted", arg: { id: "a", name: "title-a", color: "#123456", seeded: false } });
  });

  it("never starts the same context twice", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.observe(info("a"));
    bridge.contextStarted("a", "startup");
    bridge.seed([info("a")]);
    expect(calls.filter((c) => c.fn === "contextStarted")).toHaveLength(1);
  });

  it("starts a walk-in character when a live claude pane is first observed", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.observe(info("a", "needs-input"));
    expect(calls).toEqual([
      { fn: "contextStarted", arg: { id: "a", name: "a", seeded: false } },
      { fn: "setActivity", arg: { id: "a", activity: "needs-input" } },
    ]);
    bridge.observe(undefined);
    bridge.observe(info("b", "idle", "shell"));
    expect(calls).toHaveLength(2);
  });

  it("restarts the worker on a /clear context start, and ignores other repeats", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.contextStarted("a", "startup");
    bridge.contextStarted("a", "resume");
    bridge.contextStarted("a", "clear");
    expect(calls.map((c) => c.fn)).toEqual(["contextStarted", "contextStarted"]);
  });

  it("ends a context once and forgets it so it can start again", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.contextStarted("a");
    bridge.contextEnded("a");
    bridge.contextStarted("a");
    expect(calls.map((c) => c.fn)).toEqual(["contextStarted", "contextEnded", "contextStarted"]);
  });

  it("maps sub-agents to interns under the parent session", () => {
    const { sim, calls } = fakeSim();
    const bridge = createOfficeBridge(sim, () => undefined);
    bridge.subagentStarted("p", "i1", "scout");
    bridge.subagentStarted("p", "i2");
    bridge.subagentEnded("i1");
    expect(calls).toEqual([
      { fn: "subagentStarted", arg: { id: "i1", parentId: "p", name: "scout" } },
      { fn: "subagentStarted", arg: { id: "i2", parentId: "p" } },
      { fn: "subagentEnded", arg: { id: "i1" } },
    ]);
  });

  it("forwards brain access by session id", () => {
    const { sim, calls } = fakeSim();
    createOfficeBridge(sim, () => undefined).access("a", "search");
    expect(calls).toEqual([{ fn: "access", arg: { id: "a", kind: "search" } }]);
  });
});
