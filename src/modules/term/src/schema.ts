import type { ModuleSettingsDef } from "../../../core";
import type { PathMode } from "./vault-paths";
import { DEFAULT_SOUNDS, type SoundSettings } from "./alert";
import { DEFAULT_NOTIFY, type NotifyPrefs } from "./desktop-notify";
import { DEFAULT_APPEARANCE, mergeAppearance, type AppearanceSettings } from "./appearance";
import { parsePersisted, PERSIST_VERSION, type PersistedSession } from "./persist";

export interface SavedFolder {
  name: string;
  /** Absolute path (may be outside the vault). */
  path: string;
}

export interface TermSettings {
  savedFolders: SavedFolder[];
  pathMode: PathMode;
  nodePath: string;
  defaultProfile: string;
  /** Absolute path to a user-chosen shell (e.g. /bin/bash); empty = none. Adds the "custom" profile. */
  customShellPath: string;
  /** Whitespace-separated args for the custom shell. */
  customShellArgs: string;
  /** Empty = vault root. */
  claudeStartFolder: string;
  claudeCommand: string;
  /** Seconds of quiet before a non-hook CLI session shows "finished". */
  idleSeconds: number;
  /** Save terminal output so it can be shown again after a restart. */
  restoreScrollback: boolean;
  scrollbackLines: number;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  queueCollapsed: boolean;
  /** Selected right-sidebar tab. */
  queueTab: "triage" | "todo";
  /** Vault note that backs the sidebar checklist. */
  todoFile: string;
  /** Share of the session sidebar height given to the checklist (0..1). */
  todoRatio: number;
  sounds: SoundSettings;
  /** OS notifications per event while Obsidian is in the background. */
  notify: NotifyPrefs;
  appearance: AppearanceSettings;
}

export const DEFAULT_SETTINGS: TermSettings = {
  savedFolders: [],
  pathMode: "relative",
  nodePath: "",
  defaultProfile: "powershell",
  customShellPath: "",
  customShellArgs: "-l",
  claudeStartFolder: "",
  claudeCommand: "claude",
  idleSeconds: 10,
  restoreScrollback: true,
  scrollbackLines: 2000,
  sidebarWidth: 240,
  sidebarCollapsed: false,
  queueCollapsed: false,
  queueTab: "todo",
  todoFile: "Todo.md",
  todoRatio: 0.5,
  sounds: DEFAULT_SOUNDS,
  notify: DEFAULT_NOTIFY,
  appearance: DEFAULT_APPEARANCE,
};


/** The `term` namespace: terminal settings plus the session metadata that used to live in kyle-term's data.json. */
export interface TermData extends TermSettings {
  version: number;
  sessions: PersistedSession[];
}

export function mergeSounds(saved: Partial<SoundSettings> | undefined): SoundSettings {
  const d = DEFAULT_SOUNDS;
  return {
    muted: saved?.muted ?? d.muted,
    master: saved?.master ?? d.master,
    events: {
      "needs-input": { ...d.events["needs-input"], ...saved?.events?.["needs-input"] },
      finished: { ...d.events.finished, ...saved?.events?.finished },
      "sub-agent-done": { ...d.events["sub-agent-done"], ...saved?.events?.["sub-agent-done"] },
    },
  };
}

export const TERM_DEFAULTS = { ...DEFAULT_SETTINGS, version: PERSIST_VERSION, sessions: [] as PersistedSession[] };

export const termSettings: ModuleSettingsDef = { id: "term", defaults: structuredClone(TERM_DEFAULTS) as unknown as Record<string, unknown> };

/** Fills and un-shares nested defaults on a loaded `modules.term` object (mutated in place). */
export function normalizeTerm(ns: object): void {
  const d = ns as unknown as TermData;
  d.savedFolders = (Array.isArray(d.savedFolders) ? d.savedFolders : []).map((f) => ({ ...f }));
  d.sounds = mergeSounds(d.sounds);
  d.notify = { ...DEFAULT_NOTIFY, ...(d.notify as Partial<NotifyPrefs> | undefined) };
  d.appearance = mergeAppearance(d.appearance);
  d.sessions = parsePersisted(d.sessions);
  if (typeof d.version !== "number") d.version = PERSIST_VERSION;
}
