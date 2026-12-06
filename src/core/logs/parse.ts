import { classify, type CommandRisk } from "../domain/commandRisk";
import { countHits, searchRoot, toVaultRelative } from "../domain/access";
import { BUILTIN_RULES, redact } from "../redact";
import { isShellTool, isWriteTool, normalizeCommand, normalizeSig, pathRel } from "./normalize";
import type { DerivedRecord, PriceTable, Profile } from "./types";
import { costOf, priceFor } from "./prices";

type Obj = Record<string, unknown>;

const SEARCH_TOOLS = new Set(["Grep", "Glob"]);
const MAX_PATTERN = 200;
const MAX_CMD_RAW = 160;

export interface PendingCall {
  tool: string;
  cmdNorm?: string;
  t: string;
  /** Grep/Glob inside the vault: vault-relative root and normalised pattern. */
  search?: { root: string; vault: string; pattern?: string };
  /** Read: its `file_read` record is emitted when the result pairs up, so it can carry duration and result size. */
  read?: { pathRel: string; vault?: string; ranged: boolean };
  /** Usage records seen in the run when the call was made (carried cost is derived from it, see carried.ts). */
  turn: number;
  /** Risk of the raw command line (flags are gone from `cmdNorm`). */
  risk?: CommandRisk;
  /** Redacted, length-capped raw command line; only copied onto the record when it is risky or blocked. */
  cmdRaw?: string;
}

/** Per-transcript parser memory, persisted in state.json so ingest can resume mid-session. */
export interface ParseState {
  pending: Record<string, PendingCall>;
  lastTool?: string;
  lastUsageMsgId?: string;
  model?: string;
  /** Usage records emitted so far in this transcript (a tool call's `turn`). */
  turns?: number;
}

export interface ParseCtx {
  sessionId: string;
  cwd?: string;
  /** Vault root(s); Grep/Glob/Read outside them produce no search record or timed read. Absent = none. */
  vaultRoot?: string | readonly string[];
  profile: Profile;
  prices?: PriceTable;
  state: ParseState;
}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const PERMISSION_DENIED = /permission[^.\n]{0,40}denied|requires? (?:user )?(?:approval|permission)|user (?:rejected|denied)|doesn't want to proceed/i;
const INTERRUPT = /\[?Request interrupted by user/i;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) => (isObj(b) ? (str(b.text) ?? (typeof b.content === "string" ? b.content : "")) : ""))
    .join("\n");
}

function usageRecord(t: string, model: string, usage: Obj, ctx: ParseCtx): DerivedRecord {
  const tokens = {
    inputTokens: num(usage.input_tokens),
    outputTokens: num(usage.output_tokens),
    cacheRead: num(usage.cache_read_input_tokens),
    cacheWrite: num(usage.cache_creation_input_tokens),
  };
  const rec: DerivedRecord = { type: "usage", t, model, ...tokens };
  const price = priceFor(model, ctx.prices);
  if (price) rec.costUsd = costOf(price, tokens);
  return rec;
}

/** Scope and normalised pattern of a Grep/Glob call; undefined when the search root is outside the vault. */
const vaultsOf = (ctx: ParseCtx): readonly string[] => (ctx.vaultRoot === undefined ? [] : typeof ctx.vaultRoot === "string" ? [ctx.vaultRoot] : ctx.vaultRoot);

function searchInfo(input: Obj, ctx: ParseCtx): PendingCall["search"] {
  let root: string | undefined;
  let vault = "";
  for (const v of vaultsOf(ctx)) {
    root = searchRoot(v, str(input.path), ctx.cwd);
    if (root !== undefined) {
      vault = v;
      break;
    }
  }
  if (root === undefined) return undefined;
  const pattern = str(input.pattern);
  return { root, vault, ...(pattern ? { pattern: redact(pattern, BUILTIN_RULES).slice(0, MAX_PATTERN) } : {}) };
}

/** Hit count of a tool_result, or undefined when the result carries no countable text (old or odd shapes). */
function resultHits(content: unknown): number | undefined {
  const text = typeof content === "string" ? content : Array.isArray(content) ? textOf(content) : undefined;
  if (text === undefined || text.trim() === "") return undefined;
  return countHits(text);
}

function onAssistant(o: Obj, t: string, ctx: ParseCtx): DerivedRecord[] {
  const m = isObj(o.message) ? o.message : undefined;
  if (!m) return [];
  const out: DerivedRecord[] = [];
  const model = str(m.model);
  if (model) ctx.state.model = model;
  if (isObj(m.usage) && model && m.id !== ctx.state.lastUsageMsgId) {
    ctx.state.lastUsageMsgId = str(m.id);
    out.push(usageRecord(t, model, m.usage, ctx));
    ctx.state.turns = (ctx.state.turns ?? 0) + 1;
  }
  const blocks = Array.isArray(m.content) ? m.content.filter(isObj) : [];
  if (!blocks.some((b) => b.type === "tool_use")) {
    if (blocks.some((b) => b.type === "text")) ctx.state.lastTool = undefined;
    return out;
  }
  for (const b of blocks) {
    if (b.type !== "tool_use") continue;
    const tool = str(b.name) ?? "unknown";
    const input = isObj(b.input) ? b.input : {};
    const id = str(b.id);
    const cmdNorm = isShellTool(tool) && str(input.command) ? normalizeCommand(str(input.command) ?? "") : undefined;
    const search = SEARCH_TOOLS.has(tool) && vaultsOf(ctx).length > 0 ? searchInfo(input, ctx) : undefined;
    const file = str(input.file_path) ?? str(input.notebook_path);
    const rel = file ? pathRel(file, ctx.cwd) : undefined;
    const readVault = rel && tool === "Read" && file ? vaultsOf(ctx).find((v) => toVaultRelative(v, file, ctx.cwd) !== undefined) : undefined;
    const read = rel && tool === "Read" ? { pathRel: rel, ...(readVault !== undefined ? { vault: readVault } : {}), ranged: input.offset !== undefined || input.limit !== undefined } : undefined;
    const risk = cmdNorm !== undefined ? classify(str(input.command) ?? "") : undefined;
    const cmdRaw = cmdNorm !== undefined ? redact(str(input.command) ?? "", BUILTIN_RULES).replace(/\s+/g, " ").trim().slice(0, MAX_CMD_RAW) : undefined;
    if (id) ctx.state.pending[id] = { tool, t, turn: ctx.state.turns ?? 0, ...(cmdRaw ? { cmdRaw } : {}), ...(cmdNorm !== undefined ? { cmdNorm } : {}), ...(search ? { search } : {}), ...(read ? { read } : {}), ...(risk ? { risk } : {}) };
    ctx.state.lastTool = tool;
    if (rel && !read && isWriteTool(tool)) out.push({ type: "file_write", t, pathRel: rel });
  }
  return out;
}

function onUser(o: Obj, t: string, ctx: ParseCtx): DerivedRecord[] {
  if (o.isMeta === true) return [];
  const m = isObj(o.message) ? o.message : undefined;
  if (!m) return [];
  const out: DerivedRecord[] = [];
  const blocks = Array.isArray(m.content) ? m.content.filter(isObj) : [];
  const results = blocks.filter((b) => b.type === "tool_result");
  for (const r of results) {
    const id = str(r.tool_use_id);
    const p = id ? ctx.state.pending[id] : undefined;
    if (!p || !id) continue;
    delete ctx.state.pending[id];
    const ok = r.is_error !== true;
    const text = textOf(r.content);
    // Only the size survives; the result text is dropped with this scope.
    const resultTokens = Math.ceil(text.length / 4);
    const turn = p.turn ?? 0;
    const rec: DerivedRecord = { type: "tool_call", t, tool: p.tool, ok, resultTokens, turn };
    if (p.cmdNorm !== undefined) rec.cmdNorm = p.cmdNorm;
    if (p.risk) rec.risk = p.risk;
    const dur = Date.parse(t) - Date.parse(p.t);
    if (Number.isFinite(dur) && dur >= 0) rec.durationMs = dur;
    const denied = PERMISSION_DENIED.exec(text);
    if (denied) rec.blocked = true;
    if (p.cmdRaw && (p.risk || denied)) rec.cmdRaw = p.cmdRaw;
    if (p.read) out.push({ type: "file_read", t: p.t, pathRel: p.read.pathRel, ...(p.read.vault !== undefined ? { vault: p.read.vault } : {}), ...(rec.durationMs !== undefined ? { durationMs: rec.durationMs } : {}), resultTokens, turn, ...(p.read.ranged ? { ranged: true } : {}) });
    out.push(rec);
    if (p.search && ok) {
      // Only the count survives; the result text is dropped with this scope.
      const hits = resultHits(r.content);
      const s: DerivedRecord = { type: "search", t, tool: p.tool, root: p.search.root, vault: p.search.vault };
      if (p.search.pattern !== undefined) s.pattern = p.search.pattern;
      if (hits !== undefined) s.hits = hits;
      if (rec.durationMs !== undefined) s.durationMs = rec.durationMs;
      out.push(s);
    }
    if (!ok) out.push({ type: "error", t, tool: p.tool, sigText: normalizeSig(text), ...(p.cmdNorm !== undefined ? { cmdNorm: p.cmdNorm } : {}) });
    if (denied) out.push({ type: "permission_denied", t, tool: p.tool, pattern: p.cmdNorm ?? p.tool });
    if (INTERRUPT.test(text)) {
      out.push({ type: "interrupt", t, afterTool: p.tool });
      ctx.state.lastTool = undefined;
    }
  }
  const userText = typeof m.content === "string" ? m.content : blocks.filter((b) => b.type === "text").map((b) => str(b.text) ?? "").join("\n");
  if (userText.length > 0 && results.length === 0) {
    if (INTERRUPT.test(userText)) out.push({ type: "interrupt", t, afterTool: ctx.state.lastTool ?? null });
    else if (ctx.state.lastTool) {
      const rec: DerivedRecord = { type: "user_correction", t, afterTool: ctx.state.lastTool };
      if (ctx.profile !== "work") rec.excerpt = userText.slice(0, 120);
      out.push(rec);
    }
    ctx.state.lastTool = undefined;
  }
  return out;
}

type Handler = (o: Obj, t: string, ctx: ParseCtx) => DerivedRecord[];
const HANDLERS: Readonly<Record<string, Handler>> = { assistant: onAssistant, user: onUser };

/**
 * Maps one transcript line to derived records (tolerant: unknown types return undefined so the
 * caller counts them as skipped; never throws on odd shapes).
 */
export function parseTranscriptLine(line: unknown, ctx: ParseCtx): DerivedRecord[] | undefined {
  if (!isObj(line)) return undefined;
  const handler = typeof line.type === "string" ? HANDLERS[line.type] : undefined;
  if (!handler) return undefined;
  const t = str(line.timestamp);
  if (!t) return [];
  return handler(line, t, ctx);
}
