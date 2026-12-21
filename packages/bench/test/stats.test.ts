import { describe, expect, it } from 'vitest';
import { breakEvenTraffic, cagCostAtTraffic, wilson } from '../src/index.js';

describe('wilson', () => {
  it('gives a wide interval for 8 questions and a narrower one for 100', () => {
    const small = wilson(6, 8);
    const large = wilson(75, 100);
    expect(small.high - small.low).toBeGreaterThan(0.45);
    expect(large.high - large.low).toBeLessThan(0.2);
  });

  it('stays inside 0 and 1 at the extremes', () => {
    expect(wilson(20, 20).high).toBe(1);
    expect(wilson(0, 20).low).toBe(0);
  });
});

describe('traffic model', () => {
  it('makes almost every question warm at one per minute, almost none at one per hour', () => {
    expect(cagCostAtTraffic(60, 1, 10).warmShare).toBeGreaterThan(0.99);
    expect(cagCostAtTraffic(1, 1, 10).warmShare).toBeLessThan(0.1);
  });

  it('finds the traffic where CAG and RAG cost the same', () => {
    const q = breakEvenTraffic(5, 1, 10)!;
    expect(cagCostAtTraffic(q, 1, 10).cost).toBeCloseTo(5, 6);
  });

  it('says never when even a warm cache costs more than RAG', () => {
    expect(breakEvenTraffic(1, 2, 10)).toBeNull();
  });
});
