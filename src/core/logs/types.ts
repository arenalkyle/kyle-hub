export type Profile = "home" | "work";
export const PROFILES: readonly Profile[] = ["home", "work"];

/** Price per million tokens, keyed by model id. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
export type PriceTable = Readonly<Record<string, ModelPrice>>;

export interface RepoMapEntry {
  path: string;
  profile: Profile;
  name?: string;
}

/** A hook event forwarded by kyle-hook.js (KH_TICKET / KH_RUN are passed through when set). */
export interface HookEvent {
  sessionId: string;
  name: string;
  t?: string;
  state?: string;
  runId?: string;
  ticketId?: string;
  cwd?: string;
  profile?: Profile;
  accountId?: string;
  /** Sub-agent events: `sessionId` is the sub-agent id, this is the owning session. */
  parentSessionId?: string;
  agentType?: string;
  /** Vault access (LOCK-63): vault-relative path, search pattern and root, hit count; never contents. */
  access?: { kind: "read" | "write" | "search"; path?: string; pattern?: string; root?: string; hits?: number; before?: string; after?: string; vault?: string };
}

export interface IngestOptions {
  /** Restrict to one profile; omitted = all profiles. */
  profile?: Profile;
  /** Restrict transcript ingest to one Claude session (the transcript file's basename). */
  sessionId?: string;
}

export interface RunMeta {
  outcome?: string;
  summaryCommented?: boolean;
  accountId?: string;
}

export interface IngestResult {
  runsUpdated: number;
  records: number;
  /** Transcript/hook lines that were not mapped to a derived record (unknown types, malformed JSON). */
  skipped: number;
  /** Runs whose files this pass appended to (absent when none). */
  runIds?: string[];
}

/** One line of `<profile>/index.jsonl`: a summary of one run, rewritten by ingest. */
export interface RunIndexEntry {
  runId: string;
  sessionId: string;
  ticketId?: string;
  repo?: string;
  profile: Profile;
  model?: string;
  start: string;
  end?: string;
  durationMs: number;
  costUsd: number;
  toolCalls: number;
  errors: number;
  denials: number;
  outcome?: string;
  summaryCommented?: boolean;
  /** Claude account the run used (`core.accounts` id); absent for Claude's own default dir. */
  accountId?: string;
}

export interface RunQuery {
  /** ISO timestamp or date; keeps runs starting at or after it. */
  since?: string;
  ticketId?: string;
  repo?: string;
  accountId?: string;
  /** Only runs of this profile (the vault profile for the dashboard and retro). */
  profile?: Profile;
  /** Only runs launched for a ticket (carry a ticketId); hides unprompted sessions. */
  ticketedOnly?: boolean;
  limit?: number;
}

export interface SpendDay {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  costUsd: number;
}

/** One assistant message's usage (derived `usage` record) for the usage tracker. */
export interface UsageEvent {
  /** ISO timestamp. */
  t: string;
  /** Input + output + cache-write tokens (cache reads are excluded: they barely count against plan limits). */
  tokens: number;
  costUsd: number;
  accountId?: string;
}

export interface LogService {
  ingest(opts?: IngestOptions): Promise<IngestResult>;
  /** True while an ingest is running (set by the plugin's event-emitting wrapper). */
  ingestBusy?(): boolean;
  /** Latest mtime (ms) of the run index files, 0 when none exist; lets a view notice ingests done by another process. */
  indexMtimeMs?(): number;
  appendHookEvent(event: HookEvent): void;
  /** Appends a `human_open` record to the profile's human spool; never throws. */
  appendHumanOpen(event: HumanOpenEvent): void;
  /** Records `outcome` / `summaryCommented` on a run and refreshes its index entry; no-op when the run is unknown. */
  annotateRun(runId: string, meta: RunMeta): Promise<void>;
  runs(q?: RunQuery): Promise<RunIndexEntry[]>;
  run(runId: string): Promise<RunIndexEntry | undefined>;
  records(runId: string): AsyncIterable<DerivedRecord>;
  countSince(ts: string): Promise<number>;
  spendByDay(days: number, profile?: Profile): Promise<SpendDay[]>;
  /** Usage events of runs on `accountId` (any account when omitted) at or after `since` (ISO); reads derived records only. */
  usageEvents(since: string, accountId?: string): Promise<UsageEvent[]>;
  /** Vault accesses hooks recorded at or after `since` (ISO), from the hook spool of `profile` (every profile when omitted). Paths only, never contents. */
  accessSince(since: string, profile?: Profile): Promise<AccessRecord[]>;
  /** Human note opens at or after `since` (ISO), from the human spool of `profile` (every profile when omitted). */
  humanOpensSince(since: string, profile?: Profile): Promise<HumanOpenEntry[]>;
}

/** A vault access a hook recorded (LOCK-63), read back from the hook spool. */
export interface AccessRecord {
  t: string;
  kind: "read" | "write" | "search";
  /** Sub-agent id when the access came from a sub-agent, else the session id. */
  sessionId: string;
  parentSessionId?: string;
  /** Vault-relative path when the access has one. */
  path?: string;
  /** Write content hashes (see `VaultAccess`); only on writes. */
  before?: string;
  after?: string;
  /** Vault root the access was in (absent on older records: first configured vault). */
  vault?: string;
}

/** A human note open read back from the human spool (LOCK-65). */
export interface HumanOpenEntry {
  t: string;
  /** Vault-relative note path. */
  path: string;
}

/** Derived record: one JSON object per line in runs/<runId>.jsonl. */
export interface DerivedRecord {
  type: string;
  runId?: string;
  t: string;
  [key: string]: unknown;
}

/** Carried cost of a tool result, derived at read time by `withCarried` (never stored). */
export interface CarriedFields {
  carriedTokens?: number;
  carriedUsd?: number;
}

/** A finished tool call. `resultTokens` is chars/4 of the result text (the text is not kept). */
export interface ToolCallRecord extends DerivedRecord, CarriedFields {
  type: "tool_call";
  tool: string;
  ok: boolean;
  cmdNorm?: string;
  durationMs?: number;
  /** Usage records seen in the run when the call was made; later turns carry its result. */
  turn?: number;
  resultTokens?: number;
  /** Risk of the raw command line (Bash/PowerShell only). */
  risk?: "destructive" | "force" | "bypass";
  /** The result matched a permission-denied message. */
  blocked?: true;
  /** Redacted raw command (max 160 chars); only on risky or blocked shell calls. */
  cmdRaw?: string;
}

/** A Read, in or out of a vault. `ranged` is set when the Read had offset/limit; whole-file reads lack it. */
export interface FileReadRecord extends DerivedRecord, CarriedFields {
  type: "file_read";
  pathRel: string;
  vault?: string;
  durationMs?: number;
  turn?: number;
  resultTokens?: number;
  ranged?: true;
}

/** Transcript Grep/Glob call inside the vault (LOCK-65). `hits` is omitted when unknown (never 0 by default). */
export interface SearchRecord extends DerivedRecord {
  type: "search";
  tool: "Grep" | "Glob";
  /** Redacted, length-capped pattern. */
  pattern?: string;
  /** Vault-relative search root (`.` for the vault root). */
  root: string;
  /** Vault root the search ran in (records before multi-vault support lack it: first configured vault). */
  vault?: string;
  hits?: number;
  durationMs?: number;
}

/** The user opened a note in Obsidian (LOCK-65). Kept apart from runs; the vitals human line reads these. */
export interface HumanOpenRecord extends DerivedRecord {
  type: "human_open";
  /** Vault-relative note path. */
  path: string;
}

export interface HumanOpenEvent {
  profile: Profile;
  /** Vault-relative note path. */
  path: string;
  t?: string;
}
