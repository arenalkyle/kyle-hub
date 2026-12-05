import type { RunIndexEntry } from "../../../core/logs/types";
import { isNoiseSignature, parseErrorSignature } from "./detectors/repeatedError";
import type { Cluster } from "./types";

export const MAX_OFFENDERS = 5;
export const MAX_OUTLIERS = 3;
export const MAX_SUGGESTIONS = 3;
const MAX_RUN_IDS = 4;

const two = (n: number): string => String(n).padStart(2, "0");

/** `YYYY-MM-DD-HHmm` in local time: the note file name without extension. */
export const noteName = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;

/** Vault-relative path of the note: `<Brain folder>/retros/YYYY-MM-DD-HHmm.md`. */
export const notePath = (brainFolder: string, d: Date): string => `${brainFolder.replace(/[\/]+$/, "")}/retros/${noteName(d)}.md`;

export interface ClusterLabel {
  label: string;
  /** Short stderr excerpt (empty for kinds without one). */
  excerpt: string;
}

export function describeCluster(c: Cluster): ClusterLabel {
  if (c.kind === "repeated_error") {
    const p = parseErrorSignature(c.signature);
    return { label: p.command !== undefined ? `\`${p.command}\` fails (${p.tool})` : `${p.tool} error`, excerpt: p.text };
  }
  if (c.kind === "outlier") return { label: c.signature.replace(/^outlier:/, "Outlier ").replace(/:/g, " "), excerpt: "" };
  return { label: c.signature, excerpt: "" };
}

export const isNoiseCluster = (c: Cluster): boolean => c.kind === "repeated_error" && isNoiseSignature(c.signature);

/** Top runs by cost, then duration. */
export function topOutliers(runs: readonly RunIndexEntry[], n = MAX_OUTLIERS): RunIndexEntry[] {
  return [...runs].sort((a, b) => b.costUsd - a.costUsd || b.durationMs - a.durationMs).slice(0, n);
}

export interface SuggestionRow {
  text: string;
  ticketId?: string;
}

export interface RetroNoteData {
  now: Date;
  /** ISO start of the window (the previous watermark, or the first run). */
  windowStart: string;
  runs: readonly RunIndexEntry[];
  /** Detected clusters, any kind, most frequent first. */
  clusters: readonly Cluster[];
  suggestions: readonly SuggestionRow[];
}

const mins = (ms: number): string => `${Math.round(ms / 60_000)} min`;
const day = (iso: string): string => iso.slice(0, 10);

/** The retro note: fixed sections, about one screen. */
export function renderNote(d: RetroNoteData): string {
  const sessions = new Set(d.runs.map((r) => r.sessionId)).size;
  const cost = d.runs.reduce((s, r) => s + r.costUsd, 0);
  const real = d.clusters.filter((c) => !isNoiseCluster(c) && c.kind !== "outlier");
  const noise = d.clusters.filter(isNoiseCluster);
  const windowEnd = d.now.toISOString();
  const lines = [
    "---",
    "type: retro",
    `window_start: ${d.windowStart}`,
    `window_end: ${windowEnd}`,
    `runs: ${d.runs.length}`,
    `cost_usd: ${cost.toFixed(2)}`,
    "---",
    "",
    `# Retro ${noteName(d.now)}`,
    "",
    "## Summary",
    "",
    `- Runs analysed: ${d.runs.length} (${sessions} sessions)`,
    `- Cost: $${cost.toFixed(2)}`,
    `- Window: ${day(d.windowStart)} to ${day(windowEnd)}`,
    "",
    "## Repeat offenders",
    "",
  ];
  if (real.length === 0) lines.push("None above the thresholds.");
  for (const c of real.slice(0, MAX_OFFENDERS)) {
    const { label, excerpt } = describeCluster(c);
    lines.push(`- ${label}: ${c.count}x${excerpt ? `, "${excerpt}"` : ""} (runs: ${c.runIds.slice(0, MAX_RUN_IDS).map((r) => `\`${r}\``).join(", ")})`);
  }
  lines.push("", "## Cost outliers", "");
  const out = topOutliers(d.runs);
  if (out.length === 0) lines.push("No runs.");
  for (const r of out) lines.push(`- \`${r.runId}\`: $${r.costUsd.toFixed(2)}, ${mins(r.durationMs)}${r.repo ? `, ${r.repo}` : ""}`);
  lines.push("", "## Suggestions", "");
  if (d.suggestions.length === 0) lines.push("Nothing actionable this time.");
  for (const s of d.suggestions.slice(0, MAX_SUGGESTIONS)) lines.push(`- ${s.text}${s.ticketId ? ` ([[${s.ticketId}]])` : ""}`);
  lines.push("", "## Noise", "");
  lines.push(noise.length === 0 ? "Nothing skipped." : `Skipped ${noise.length} cluster${noise.length === 1 ? "" : "s"} with no distinguishing command or message: ${noise.slice(0, 3).map((c) => `${c.count}x ${describeCluster(c).label}`).join("; ")}.`);
  return `${lines.join("\n")}\n`;
}
