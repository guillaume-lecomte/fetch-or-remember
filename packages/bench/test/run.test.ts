import { describe, expect, it } from 'vitest';
import { MockProvider, type PriceList } from '@fetch-or-remember/core';
import { HashEmbedder, InMemoryVectorStore } from '@fetch-or-remember/rag';
import { buildReport, runBench } from '../src/index.js';

const prices: PriceList = {
  checkedAt: 'test',
  source: 'https://example.com',
  models: { mock: { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 } },
};

describe('runBench on the mock model', () => {
  it('asks every question to every strategy and reports the cache behaviour', async () => {
    const result = await runBench({
      sizes: [20],
      strategies: ['rag-naive', 'rag-filtered', 'cag'],
      perCategory: 3,
      llm: new MockProvider(),
      embedder: new HashEmbedder(),
      makeStore: () => new InMemoryVectorStore(),
      prices,
    });
    expect(result.rows).toHaveLength(3 * 15);
    const cag = result.rows.filter((r) => r.strategy === 'cag');
    expect(cag[0]!.cacheWriteTokens).toBeGreaterThan(0);
    expect(cag[1]!.cacheReadTokens).toBeGreaterThan(0);

    const report = buildReport(result, { model: 'mock', embedder: 'hash', date: 'test' });
    expect(report.markdown).toContain('simulated');
    expect(report.accuracySvg).toContain('<svg');
  });

  it('marks CAG as not fitting when the box exceeds the window, instead of crashing', async () => {
    const result = await runBench({
      sizes: [6000],
      strategies: ['cag'],
      perCategory: 1,
      llm: new MockProvider(),
      embedder: new HashEmbedder(),
      makeStore: () => new InMemoryVectorStore(),
      prices,
    });
    expect(result.rows.every((r) => r.reason === 'box does not fit in the context window')).toBe(
      true,
    );
  });
});
