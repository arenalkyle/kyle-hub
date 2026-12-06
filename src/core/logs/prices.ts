import type { ModelPrice, PriceTable } from "./types";

/** Bump when DEFAULT_PRICES changes, so stored run costs are recomputed once. */
export const PRICES_VERSION = 1;

/** USD per million tokens: input, output, cache read and 5-minute cache write (1.25x input). */
const p = (input: number, output: number, cacheRead = input / 10): ModelPrice => ({ input, output, cacheRead, cacheWrite: input * 1.25 });

/** Anthropic first-party API list prices. A settings `logs.prices` entry for the same model wins. */
export const DEFAULT_PRICES: PriceTable = {
  "claude-fable-5-2": p(8, 40, 0.2),
  "claude-fable-5-1": p(10, 50),
  "claude-fable-5": p(10, 50),
  "claude-opus-5-5": p(4, 20, 0.2),
  "claude-opus-5": p(5, 25),
  "claude-opus-4-8": p(5, 25),
  "claude-opus-4-7": p(5, 25),
  "claude-opus-4-6": p(5, 25),
  "claude-opus-4-5": p(5, 25),
  "claude-sonnet-5-5": p(2, 10, 0.1),
  "claude-sonnet-5": p(2, 10),
  "claude-sonnet-4-6": p(3, 15),
  "claude-sonnet-4-5": p(3, 15),
  "claude-haiku-5-5": p(0.1, 0.5),
  "claude-haiku-4-5": p(1, 5),
};

/** Newest model of each family: the estimate for an id this table does not know yet. */
const FAMILY_FALLBACK: Readonly<Record<string, string>> = {
  "claude-fable": "claude-fable-5-2",
  "claude-mythos": "claude-fable-5-2",
  "claude-opus": "claude-opus-5-5",
  "claude-sonnet": "claude-sonnet-5-5",
  "claude-haiku": "claude-haiku-5-5",
};

/**
 * Price for a transcript model id. Order: exact settings entry, exact default, longest default id the model starts
 * with (date or `[1m]` suffixes), then the family's newest model. Undefined for non-Claude ids such as `<synthetic>`.
 */
export function priceFor(model: string | undefined, custom: PriceTable = {}): ModelPrice | undefined {
  if (!model) return undefined;
  const exact = custom[model] ?? DEFAULT_PRICES[model];
  if (exact) return exact;
  const id = model.toLowerCase().replace(/^(anthropic\.|us\.anthropic\.)/, "");
  const prefix = Object.keys(DEFAULT_PRICES)
    .filter((k) => id === k || id.startsWith(`${k}-`) || id.startsWith(`${k}[`) || id.startsWith(`${k}@`))
    .sort((a, b) => b.length - a.length)[0];
  if (prefix) return DEFAULT_PRICES[prefix];
  const family = Object.keys(FAMILY_FALLBACK).find((f) => id.startsWith(f));
  return family ? DEFAULT_PRICES[FAMILY_FALLBACK[family] as string] : undefined;
}

/** Cost in USD of one usage record's tokens, rounded to 1e-8. */
export function costOf(price: ModelPrice, t: { inputTokens: number; outputTokens: number; cacheRead: number; cacheWrite: number }): number {
  const cost = t.inputTokens * price.input + t.outputTokens * price.output + t.cacheRead * price.cacheRead + t.cacheWrite * price.cacheWrite;
  return Math.round(cost * 100) / 1e8;
}

/** Bump when the transcript parser's output changes (new record fields), so retained transcripts are re-parsed once. */
export const PARSE_VERSION = 3;
