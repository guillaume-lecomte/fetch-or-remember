import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';
import type { Usage } from './types.js';

const ModelPrice = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheWrite5m: z.number().nonnegative(),
  cacheWrite1h: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
});

const PriceList = z.object({
  checkedAt: z.string(),
  source: z.url(),
  models: z.record(z.string(), ModelPrice),
});

export type PriceList = z.infer<typeof PriceList>;

export function loadPriceList(path: string): PriceList {
  return PriceList.parse(parse(readFileSync(path, 'utf8')));
}

/** Cost in USD of one call. Cache writes are priced at the 5-minute TTL, the API default. */
export function costOf(usage: Usage, model: string, prices: PriceList): number {
  const price = prices.models[model];
  if (!price) throw new Error(`No price for model "${model}" in the price list`);
  const perToken = (usdPerMillion: number) => usdPerMillion / 1_000_000;
  return (
    usage.inputTokens * perToken(price.input) +
    usage.outputTokens * perToken(price.output) +
    usage.cacheWriteTokens * perToken(price.cacheWrite5m) +
    usage.cacheReadTokens * perToken(price.cacheRead)
  );
}
