import type { DerivedRecord } from "../../../../core/logs/types";
import { maskSignature } from "../normalize";
import { signalOf, str, type PerRunDetector } from "./common";

const CMD_MARK = "cmd=";

/** Failing command as a short prefix of the normalised command: binary plus its first plain subcommand (`npm test`, `git push`, `rtk git`). */
export function commandPrefix(cmdNorm: string | undefined): string | undefined {
  const first = cmdNorm?.split(" ; ")[0]?.trim();
  if (!first) return undefined;
  const [bin, sub] = first.split(/\s+/);
  const prefix = bin !== undefined && sub !== undefined && /^[a-z][\w-]*$/i.test(sub) ? `${bin} ${sub}` : bin;
  return prefix?.replace(/:/g, " ");
}

/** Signature of one error record: `err:<tool>:cmd=<prefix>:<text>` for shell tools with a known command, else `err:<tool>:<text>`. */
export function errorSignature(r: DerivedRecord): string {
  const tool = str(r.tool) ?? "unknown";
  const text = maskSignature(str(r.sigText) ?? "");
  const cmd = commandPrefix(str(r.cmdNorm));
  return cmd !== undefined ? `err:${tool}:${CMD_MARK}${cmd}:${text}` : `err:${tool}:${text}`;
}

export interface ParsedErrorSig {
  tool: string;
  command?: string;
  text: string;
}

export function parseErrorSignature(signature: string): ParsedErrorSig {
  const [, tool = "tool", ...rest] = signature.split(":");
  if (rest[0]?.startsWith(CMD_MARK)) return { tool, command: rest[0].slice(CMD_MARK.length), text: rest.slice(1).join(":") };
  return { tool, text: rest.join(":") };
}

const GENERIC_TEXT = /^(?:error:?\s*)?(?:exit code <num>|command failed(?: with exit code <num>)?|<num>)?$/i;

/** Noise: no failing command and no distinguishing message (empty, or only an exit code). Never becomes a ticket. */
export function isNoiseSignature(signature: string): boolean {
  if (!signature.startsWith("err:")) return false;
  const p = parseErrorSignature(signature);
  return p.command === undefined && GENERIC_TEXT.test(p.text.trim());
}

/** One signal per failed tool result. */
export const repeatedError: PerRunDetector = (run, records) =>
  records.flatMap((r) => (r.type === "error" ? [signalOf(run, "repeated_error", errorSignature(r), r.t)] : []));
