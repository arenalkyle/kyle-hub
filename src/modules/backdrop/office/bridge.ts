import type { AccessEvent, Activity, OfficeSim } from "../../../core/domain/office";
import type { SessionInfo, SessionState } from "../../../core";

/** The sim calls the office scene drives (a subset of `OfficeSim`, so tests can pass a fake). */
export type SimPort = Pick<OfficeSim, "contextStarted" | "contextEnded" | "setActivity" | "access" | "subagentStarted" | "subagentEnded">;

/** Session state to the sim's activity: only working and needs-input are shown, everything else reads as idle. */
export function activityOf(state: SessionState): Activity {
  if (state === "working") return "working";
  if (state === "needs-input") return "needs-input";
  return "idle";
}

/** Only live Claude panes get a character. */
export function isLiveClaude(info: SessionInfo | undefined): info is SessionInfo {
  return info?.kind === "claude" && info.state !== "exited";
}

export interface OfficeBridge {
  /** Mount-time seeding: live Claude panes start already seated. */
  seed(list: readonly SessionInfo[]): void;
  /** A terminal session appeared or changed state; starts a walk-in character for an unknown live Claude pane. */
  observe(info: SessionInfo | undefined): void;
  /** `agent:context-started`; `source: "clear"` replaces the worker (the sim delivers the old paper and leaves). */
  contextStarted(sessionId: string, source?: string): void;
  /** `agent:context-ended` and `session:ended`. */
  contextEnded(sessionId: string): void;
  subagentStarted(sessionId: string, agentId: string, agentType?: string): void;
  subagentEnded(agentId: string): void;
  access(sessionId: string, kind: AccessEvent["kind"]): void;
}

/**
 * Maps session and agent events to sim calls. Owns the set of known workers so a context is never
 * started twice (the sim itself would restart a worker that already exists).
 */
export function createOfficeBridge(sim: SimPort, lookup: (id: string) => SessionInfo | undefined): OfficeBridge {
  const known = new Set<string>();

  const start = (id: string, seeded: boolean): void => {
    if (known.has(id)) return;
    known.add(id);
    const info = lookup(id);
    sim.contextStarted({
      id,
      name: info?.title ?? id.slice(0, 6),
      ...(info?.color !== undefined ? { color: info.color } : {}),
      seeded,
    });
  };

  const end = (id: string): void => {
    known.delete(id);
    sim.contextEnded({ id });
  };

  const observe = (info: SessionInfo | undefined): void => {
    if (!isLiveClaude(info)) return;
    start(info.id, false);
    sim.setActivity({ id: info.id, activity: activityOf(info.state) });
  };

  return {
    seed(list) {
      for (const info of list) {
        if (!isLiveClaude(info)) continue;
        start(info.id, true);
        sim.setActivity({ id: info.id, activity: activityOf(info.state) });
      }
    },
    observe,
    contextStarted(sessionId, source) {
      if (source === "clear") known.delete(sessionId);
      start(sessionId, false);
    },
    contextEnded: end,
    subagentStarted(sessionId, agentId, agentType) {
      sim.subagentStarted({ id: agentId, parentId: sessionId, ...(agentType !== undefined ? { name: agentType } : {}) });
    },
    subagentEnded(agentId) {
      sim.subagentEnded({ id: agentId });
    },
    access(sessionId, kind) {
      sim.access({ id: sessionId, kind });
    },
  };
}
