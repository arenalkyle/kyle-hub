import type { AlertEvent } from "./alert";

export interface NotifyPrefs {
  "needs-input": boolean;
  finished: boolean;
  /** Remind about a session left at needs-input/finished this many minutes; 0 = off. */
  waitMinutes: number;
}

export const DEFAULT_NOTIFY: NotifyPrefs = { "needs-input": true, finished: false, waitMinutes: 50 };

export interface NotifyInput {
  event: AlertEvent;
  sessionId: string;
  now: number;
  prefs: NotifyPrefs;
  /** Obsidian's window has OS focus. Notifications are only for when you're in another app. */
  focused: boolean;
  fromClaude: boolean;
  /** Last notification time per `${event}:${sessionId}`. */
  last: Record<string, number>;
}

export const NOTIFY_DEBOUNCE_MS = 5000;

/** Pure: should this transition raise an OS notification? */
export function decideNotify(i: NotifyInput): boolean {
  if (i.focused || !i.fromClaude) return false;
  if (i.event !== "needs-input" && i.event !== "finished") return false;
  if (!i.prefs[i.event]) return false;
  const t = i.last[`${i.event}:${i.sessionId}`];
  return t === undefined || i.now - t >= NOTIFY_DEBOUNCE_MS;
}

export function notifyText(event: AlertEvent, title: string, activity: string | undefined): { title: string; body: string } {
  const what = event === "needs-input" ? "needs your input" : "finished";
  return { title: `${title} ${what}`, body: activity?.trim() || "Click to open the session." };
}

interface BrowserWindowLike { isMinimized(): boolean; restore(): void; show(): void; focus(): void }

/** Bring Obsidian's window to the front (window.focus() alone doesn't raise it on Windows or macOS). */
export function raiseWindow(win: Window): void {
  try {
    const electron = require("electron") as { remote?: { getCurrentWindow?(): BrowserWindowLike } };
    const bw = electron.remote?.getCurrentWindow?.();
    if (bw) {
      if (bw.isMinimized()) bw.restore();
      bw.show();
      bw.focus();
    }
  } catch {
    // No remote module: fall back to the DOM call below.
  }
  win.focus();
}

/**
 * OS notification through Chromium's Notification API: Windows toasts (Action Center), macOS Notification Center,
 * Linux via libnotify/D-Bus. Electron grants permission to the app; macOS may ask once to allow Obsidian.
 */
export function showDesktopNotification(title: string, body: string, onClick: () => void): void {
  if (typeof Notification === "undefined") return;
  const show = (): void => {
    const n = new Notification(title, { body, silent: true });
    n.onclick = () => { n.close(); onClick(); };
  };
  if (Notification.permission === "granted") show();
  else if (Notification.permission !== "denied") void Notification.requestPermission().then((p) => { if (p === "granted") show(); });
}

/** How long a session has been waiting on you, and whether it was already reminded for this wait. */
export interface WaitTrack {
  state: string;
  since: number;
  notified: boolean;
}

export interface WaitSession {
  id: string;
  state: string;
  fromClaude: boolean;
  /** Its tile is on screen and Obsidian has focus: you've seen it, so the wait restarts. */
  viewing: boolean;
}

const WAITING = new Set(["needs-input", "finished"]);

/**
 * Pure (mutates `tracks`): ids of Claude sessions that have sat at needs-input or finished for `limitMs` without being
 * looked at. One reminder per wait; a state change or a look restarts it. `limitMs` <= 0 turns reminders off.
 */
export function dueWaitReminders(tracks: Map<string, WaitTrack>, sessions: readonly WaitSession[], now: number, limitMs: number): string[] {
  const due: string[] = [];
  const live = new Set(sessions.map((s) => s.id));
  for (const id of [...tracks.keys()]) if (!live.has(id)) tracks.delete(id);
  for (const s of sessions) {
    if (!s.fromClaude || !WAITING.has(s.state)) { tracks.delete(s.id); continue; }
    const t = tracks.get(s.id);
    if (!t || t.state !== s.state || s.viewing) { tracks.set(s.id, { state: s.state, since: now, notified: false }); continue; }
    if (limitMs > 0 && !t.notified && now - t.since >= limitMs) {
      t.notified = true;
      due.push(s.id);
    }
  }
  return due;
}

export function waitText(state: string, title: string, minutes: number): { title: string; body: string } {
  const what = state === "needs-input" ? "is still waiting for your input" : "finished and is still unread";
  return { title: `${title} ${what}`, body: `${minutes}+ minutes. Click to open the session.` };
}
