import { describe, expect, it } from 'vitest';
import { isStrategy, STRATEGIES } from '../src/index.js';

describe('strategies', () => {
  it('lists the three compared strategies', () => {
    expect(STRATEGIES).toEqual(['rag-naive', 'rag-filtered', 'cag']);
  });

  it('recognises a strategy name', () => {
    expect(isStrategy('cag')).toBe(true);
    expect(isStrategy('fine-tuning')).toBe(false);
  });
});
