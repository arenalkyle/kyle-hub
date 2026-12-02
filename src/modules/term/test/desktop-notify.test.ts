import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFY, decideNotify, notifyText, type NotifyInput } from "../src/desktop-notify";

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
