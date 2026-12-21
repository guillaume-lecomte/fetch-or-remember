import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { costOf, loadPriceList } from '../src/index.js';

const prices = loadPriceList(
  fileURLToPath(new URL('../../../config/pricing.yaml', import.meta.url)),
);
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  simulated: false,
};

describe('costOf', () => {
  it('prices a cache read at a twentieth of a normal input token on Opus 5.5', () => {
    const full = costOf({ ...usage, inputTokens: 1_000_000 }, 'claude-opus-5-5', prices);
    const read = costOf({ ...usage, cacheReadTokens: 1_000_000 }, 'claude-opus-5-5', prices);
    expect(full).toBeCloseTo(4, 6);
    expect(read).toBeCloseTo(0.2, 6);
  });

  it('prices a 5-minute cache write at 1.25 times the input price', () => {
    expect(
      costOf({ ...usage, cacheWriteTokens: 1_000_000 }, 'claude-opus-5-5', prices),
    ).toBeCloseTo(5, 6);
  });

  it('refuses a model it has no price for', () => {
    expect(() => costOf(usage, 'unknown-model', prices)).toThrow(/No price/);
  });
});
