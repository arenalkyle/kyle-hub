import type { AlertEvent } from "./alert";

export interface NotifyPrefs {
  "needs-input": boolean;
  finished: boolean;
}

export const DEFAULT_NOTIFY: NotifyPrefs = { "needs-input": true, finished: false };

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
