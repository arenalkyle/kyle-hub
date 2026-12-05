import type { TicketService } from "../../../core/services";
import { effectiveType } from "../../../core/domain/fields";
import { dataDir } from "../../../core/paths";
import type { Profile } from "../../../core/logs/types";
import type { GapsReport } from "../../../core/domain/gaps";
import type { GradingConfig } from "../../../core/domain/grading";
import { findDuplicate } from "../../../core/domain/flood";
import { detect, gatherInput } from "./detect";
import { errorSignature, parseErrorSignature } from "./detectors/repeatedError";
import { draftErrorRule, type LlmRunner } from "./llm";
import { describeCluster, isNoiseCluster, noteName, notePath, renderNote, type SuggestionRow } from "./report";
import type { Cluster } from "./types";
import { detectGapProposals, gapMemory } from "./detectors/gaps";
import { checkRecurrence } from "./recurrence";
import { commitRetro, readRetroState, retroFile, updateRetroState } from "./state";
import type { RetroSettings } from "./settings";
import { renderTemplate, type TemplateContext } from "./templates";
import { truncate } from "./templates/diffs";
import { withDiff } from "./ticketMeta";
import type { LogReader, RetroConfig } from "./types";

export const RETRO_AUTHOR = "retro";

export interface RetroDeps {
  logs: LogReader;
  tickets: TicketService;
  config: RetroConfig;
  settings: RetroSettings;
  ctx: TemplateContext;
  profiles: readonly Profile[];
  /** Directory holding `<profile>/retro.json`'s parent: `dataDir(profile)` by default. */
  stateFile?: (profile: Profile) => string;
  /** The vault's gaps report and grading config; undefined = no gap proposals. */
  readGaps?: () => { report: GapsReport; grading: GradingConfig } | undefined;
  /** Builds the Haiku runner lazily; absent = no LLM, so no repeated-error ticket is filed. */
  runner?: () => LlmRunner;
  /** The vault's Brain folder (vault-relative); retro notes go to `<folder>/retros/`. Absent = no note. */
  brainFolder?: () => string;
  /** Writes `markdown` at the vault-relative path. */
  writeNote?: (relPath: string, markdown: string) => void;
  now?: () => Date;
}

export interface RetroResult {
  created: { id: string; title: string; type: string }[];
  /** Clusters whose ticket already existed (a "seen again" comment was added). */
  seenAgain: string[];
  /** Why a cluster got no ticket (refused by the gates, or over the cap). */
  skipped: string[];
  recurred: string[];
  resolved: string[];
  clusters: number;
  /** Runs analysed after ingest. */
  newRuns: number;
  /** Vault-relative path of the retro note, when one was written. */
  notePath?: string;
  /** Set when there was nothing new to analyse; `since` is the last retro (ISO). */
  noNewRuns?: { since?: string };
}

const ERROR_EXCERPTS = 3;
const START = "<!-- retro:start -->";
const END = "<!-- retro:end -->";
const day = (iso: string): string => iso.slice(0, 10);

/** Up to 3 `run id: command -> message` lines for the cluster's failing calls (masked text only). */
export function errorExcerpts(c: Cluster, records: ReadonlyMap<string, readonly { type: string; [k: string]: unknown }[]>): string[] {
  const out: string[] = [];
  for (const runId of c.runIds) {
    const rec = (records.get(runId) ?? []).find((r) => r.type === "error" && errorSignature(r as never) === c.signature);
    if (!rec) continue;
    const cmd = typeof rec.cmdNorm === "string" ? `\`${rec.cmdNorm}\` -> ` : "";
    out.push(`\`${runId}\`: ${cmd}${typeof rec.sigText === "string" ? rec.sigText : ""}`);
    if (out.length >= ERROR_EXCERPTS) break;
  }
  return out;
}

/** Ticket body for an actionable repeated error. The block between the markers is regenerated on every retro. */
export function errorTicketBody(c: Cluster, excerpts: readonly string[], rule: string, noteLink: string, total: number): string {
  const p = parseErrorSignature(c.signature);
  return [
    `Failing command: ${p.command !== undefined ? `\`${p.command}\`` : "unknown"} (${p.tool})`,
    "",
    START,
    `Seen ${total}x (latest window: ${c.count}x across ${c.sessions.length} sessions, ${day(c.firstSeen)} to ${day(c.lastSeen)}).`,
    `Error: ${p.text}`,
    "",
    "Evidence:",
    ...excerpts.map((e) => `- ${e}`),
    END,
    "",
    "## Proposed rule",
    "",
    rule,
    "",
    `Retro note: [[${noteLink}]]`,
  ].join("\n");
}

/**
 * One retro over the given profiles: detect (with the ticketId -> type map for outliers), recurrence check on applied
 * proposals, tickets for the top clusters via the agent gates (`agent:retro`, so repeats dedupe), then commit the watermark.
 * Never touches the network or an LLM.
 */
export async function performRetro(deps: RetroDeps): Promise<RetroResult> {
  const { tickets, settings } = deps;
  const stateFile = deps.stateFile ?? ((p: Profile) => retroFile(dataDir(p)));
  const now = deps.now ?? (() => new Date());
  const result: RetroResult = { created: [], seenAgain: [], skipped: [], recurred: [], resolved: [], clusters: 0, newRuns: 0 };
  const ticketTypes = new Map(tickets.list().map((t) => [t.id, effectiveType(t)] as const));
  const actor = { agent: true, author: RETRO_AUTHOR } as const;
  let budget = settings.maxTickets;

  /** Files (or updates) a ticket only when the LLM drafts a concrete rule; otherwise the cluster stays a suggestion. */
  async function fileErrorTicket(c: Cluster, excerpts: string[], link: string): Promise<{ ticketId?: string; rule?: string; why?: string }> {
    const p = parseErrorSignature(c.signature);
    if (!deps.runner) return { why: "no LLM available" };
    if (deps.profiles.includes("work")) return { why: "LLM drafting is off for the work profile" };
    const drafted = await draftErrorRule(
      { settings: () => settings, runner: deps.runner, stateFile: stateFile(deps.profiles[0]!), now },
      { tool: p.tool, command: p.command, text: p.text, count: c.count, sessions: c.sessions.length, excerpts },
    );
    if (!drafted.ok) return { why: drafted.error };
    const fingerprint = `retro:${c.signature}`.slice(0, 200);
    const existing = findDuplicate(tickets.list(), tickets.statuses(), fingerprint);
    try {
      if (existing) {
        const prev = Number(/^Seen (\d+)x/m.exec(existing.description)?.[1] ?? 0);
        const body = errorTicketBody(c, excerpts, drafted.rule, link, prev + c.count);
        const block = body.slice(body.indexOf(START), body.indexOf(END) + END.length);
        const a = existing.description.indexOf(START);
        const b = existing.description.indexOf(END);
        if (a >= 0 && b > a) await tickets.update(existing.id, { description: existing.description.slice(0, a) + block + existing.description.slice(b + END.length) }, { author: RETRO_AUTHOR });
        await tickets.comment(existing.id, `Seen again: ${c.count}x across ${c.sessions.length} sessions (${day(c.firstSeen)} to ${day(c.lastSeen)}). Retro note: [[${link}]]`, { author: RETRO_AUTHOR });
        result.seenAgain.push(existing.id);
        return { ticketId: existing.id, rule: drafted.rule };
      }
      if (budget <= 0) {
        result.skipped.push(`${c.signature}: over the ${settings.maxTickets}-ticket cap`);
        return { rule: drafted.rule, why: "over the ticket cap" };
      }
      const issue = await tickets.create(
        { title: truncate(`Repeat error: ${p.command ?? p.tool}: ${p.text}`, 100), type: "finding", fingerprint, ...(c.repo !== undefined ? { repo: c.repo } : {}), description: errorTicketBody(c, excerpts, drafted.rule, link, c.count) },
        actor,
      );
      budget--;
      result.created.push({ id: issue.id, title: issue.title, type: "finding" });
      return { ticketId: issue.id, rule: drafted.rule };
    } catch (e) {
      result.skipped.push(`${c.signature}: ${(e as Error).message}`);
      return { rule: drafted.rule, why: (e as Error).message };
    }
  }

  for (const profile of deps.profiles) {
    const file = stateFile(profile);
    await deps.logs.ingest?.({ profile }).catch(() => undefined);
    const state = readRetroState(file);
    const input = await gatherInput(deps.logs, { config: deps.config, watermark: state.watermark, profile, ticketTypes });
    if (input.runs.length === 0) {
      result.noNewRuns = { ...(state.lastRetroAt !== undefined ? { since: state.lastRetroAt } : {}) };
      continue;
    }
    result.newRuns += input.runs.length;
    const detected = detect(input);
    result.clusters += detected.clusters.length;
    const at = now();
    const link = noteName(at);
    const suggestions: (SuggestionRow & { count: number })[] = [];

    const { verdicts, entries } = checkRecurrence(state.applied, detected.signals, deps.config.minOccurrences);
    const ids: string[] = [];
    for (const v of verdicts) {
      if (v.kind === "recurred") {
        await tickets.comment(v.entry.ticketId, `Recurred ${v.count}× since apply`, { author: RETRO_AUTHOR });
        const f = await tickets.create(
          {
            title: `Proposal ${v.entry.ticketId} did not resolve ${v.entry.signature}`,
            type: "finding",
            description: `The pattern \`${v.entry.signature}\` occurred ${v.count}x after ${v.entry.ticketId} was applied (${v.entry.appliedAt}).\n\nSignature: \`${v.entry.signature}\``,
          },
          actor,
        ).catch((e: unknown) => {
          result.skipped.push(`${v.entry.ticketId}: ${(e as Error).message}`);
          return undefined;
        });
        result.recurred.push(v.entry.ticketId);
        if (f) ids.push(f.id);
      } else if (v.kind === "resolved") {
        await tickets.comment(v.entry.ticketId, "Resolved", { author: RETRO_AUTHOR });
        result.resolved.push(v.entry.ticketId);
      }
    }
    if (entries.length > 0) updateRetroState(file, (s) => ({ ...s, applied: entries }));

    for (const c of detected.clusters) {
      if (c.kind === "outlier" || isNoiseCluster(c)) continue; // outliers live in the note; noise never becomes a ticket
      if (c.kind === "repeated_error") {
        const label = describeCluster(c).label;
        const made = await fileErrorTicket(c, errorExcerpts(c, input.records), link);
        if (made.ticketId !== undefined) ids.push(made.ticketId);
        suggestions.push({ count: c.count, ticketId: made.ticketId, text: made.rule !== undefined ? `${label}, ${c.count}x: ${made.rule}` : `${label}, ${c.count}x: needs a rule (${made.why ?? "no draft"})` });
        continue;
      }
      const t = renderTemplate(c, deps.ctx);
      const known = new Set(tickets.list().map((i) => i.id));
      if (budget <= 0 && !tickets.list().some((i) => i.title === t.title)) {
        result.skipped.push(`${c.signature}: over the ${settings.maxTickets}-ticket cap`);
        suggestions.push({ count: c.count, text: `${t.title}, ${c.count}x (over the ticket cap)` });
        continue;
      }
      try {
        const issue = await tickets.create(
          { title: t.title, type: t.type, ...(c.repo !== undefined ? { repo: c.repo } : {}), description: withDiff(t.body, t.diff) },
          actor,
        );
        if (known.has(issue.id)) {
          result.seenAgain.push(issue.id);
        } else {
          budget--;
          result.created.push({ id: issue.id, title: issue.title, type: t.type });
        }
        ids.push(issue.id);
        suggestions.push({ count: c.count, ticketId: issue.id, text: `${t.title}, ${c.count}x` });
      } catch (e) {
        result.skipped.push(`${c.signature}: ${(e as Error).message}`);
      }
    }

    let rel: string | undefined;
    const brain = deps.brainFolder?.();
    if (brain !== undefined && deps.writeNote) {
      const windowStart = state.watermark ?? input.runs.reduce((m, r) => (r.start < m ? r.start : m), input.runs[0]!.start);
      const md = renderNote({ now: at, windowStart, runs: input.runs, clusters: detected.clusters, suggestions: suggestions.sort((a, b) => b.count - a.count) });
      rel = notePath(brain, at);
      try {
        deps.writeNote(rel, md);
        result.notePath = rel;
      } catch (e) {
        result.skipped.push(`note: ${(e as Error).message}`);
        rel = undefined;
      }
    }
    commitRetro(file, detected, ids, at, rel);
  }

  if (deps.readGaps) {
    const inputs = deps.readGaps();
    const picks = detectGapProposals(inputs?.report, gapMemory(tickets.list(), tickets.statuses()), inputs?.grading);
    for (const p of picks) {
      try {
        const issue = await tickets.create({ title: p.title, type: "finding", description: p.body }, actor);
        result.created.push({ id: issue.id, title: issue.title, type: "finding" });
      } catch (e) {
        result.skipped.push(`${p.signature}: ${(e as Error).message}`);
      }
    }
  }
  return result;
}
