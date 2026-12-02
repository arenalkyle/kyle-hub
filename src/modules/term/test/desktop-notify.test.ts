import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFY, decideNotify, dueWaitReminders, notifyText, type NotifyInput, type WaitSession, type WaitTrack } from "../src/desktop-notify";

const base: NotifyInput = { event: "needs-input", sessionId: "a", now: 10_000, prefs: DEFAULT_NOTIFY, focused: false, fromClaude: true, last: {} };

describe("decideNotify", () => {
  it("notifies a Claude session needing input while Obsidian is in the background", () => {
    expect(decideNotify(base)).toBe(true);
  });
  it("stays quiet while Obsidian has focus or for plain shells", () => {
    expect(decideNotify({ ...base, focused: true })).toBe(false);
    expect(decideNotify({ ...base, fromClaude: false })).toBe(false);
  });
  it("follows per-event prefs; finished is off by default; sub-agent events never notify", () => {
    expect(decideNotify({ ...base, event: "finished" })).toBe(false);
    expect(decideNotify({ ...base, event: "finished", prefs: { ...DEFAULT_NOTIFY, finished: true } })).toBe(true);
    expect(decideNotify({ ...base, event: "sub-agent-done" })).toBe(false);
  });
  it("debounces per event and session", () => {
    expect(decideNotify({ ...base, last: { "needs-input:a": 8000 } })).toBe(false);
    expect(decideNotify({ ...base, last: { "needs-input:a": 4000 } })).toBe(true);
    expect(decideNotify({ ...base, last: { "needs-input:b": 9000 } })).toBe(true);
  });
});

describe("notifyText", () => {
  it("names the session and uses the activity as the body", () => {
    expect(notifyText("needs-input", "api", "Bash: npm test")).toEqual({ title: "api needs your input", body: "Bash: npm test" });
    expect(notifyText("finished", "api", "").body).toBe("Click to open the session.");
  });
});

describe("dueWaitReminders", () => {
  const MIN = 60_000;
  const s = (state: string, o: Partial<WaitSession> = {}): WaitSession => ({ id: "a", state, fromClaude: true, viewing: false, ...o });
  it("reminds once after the limit, then not again for the same wait", () => {
    const t = new Map<string, WaitTrack>();
    expect(dueWaitReminders(t, [s("needs-input")], 0, 50 * MIN)).toEqual([]);
    expect(dueWaitReminders(t, [s("needs-input")], 49 * MIN, 50 * MIN)).toEqual([]);
    expect(dueWaitReminders(t, [s("needs-input")], 50 * MIN, 50 * MIN)).toEqual(["a"]);
    expect(dueWaitReminders(t, [s("needs-input")], 120 * MIN, 50 * MIN)).toEqual([]);
  });
  it("restarts the wait on a state change or when you look at it", () => {
    const t = new Map<string, WaitTrack>();
    dueWaitReminders(t, [s("needs-input")], 0, 50 * MIN);
    dueWaitReminders(t, [s("finished")], 30 * MIN, 50 * MIN);
    expect(dueWaitReminders(t, [s("finished")], 60 * MIN, 50 * MIN)).toEqual([]);
    expect(dueWaitReminders(t, [s("finished", { viewing: true })], 70 * MIN, 50 * MIN)).toEqual([]);
    expect(dueWaitReminders(t, [s("finished")], 100 * MIN, 50 * MIN)).toEqual([]);
    expect(dueWaitReminders(t, [s("finished")], 120 * MIN, 50 * MIN)).toEqual(["a"]);
  });
  it("ignores working sessions, plain shells, closed sessions, and a zero limit", () => {
    const t = new Map<string, WaitTrack>();
    dueWaitReminders(t, [s("working"), s("needs-input", { id: "b", fromClaude: false })], 0, MIN);
    expect(dueWaitReminders(t, [s("working"), s("needs-input", { id: "b", fromClaude: false })], 5 * MIN, MIN)).toEqual([]);
    expect(t.size).toBe(0);
    dueWaitReminders(t, [s("needs-input")], 0, 0);
    expect(dueWaitReminders(t, [s("needs-input")], 500 * MIN, 0)).toEqual([]);
    expect(dueWaitReminders(t, [], 501 * MIN, 0)).toEqual([]);
    expect(t.size).toBe(0);
  });
});
