import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/index.js';

const book = 'x'.repeat(40_000); // about 10'000 tokens
const request = (question: string) => ({
  system: [{ text: 'You answer from the recipe box.' }, { text: book, cache: true }],
  user: question,
  maxTokens: 500,
});

describe('MockProvider prompt cache', () => {
  it('writes the cache on the first call and reads it on the next', async () => {
    let now = 0;
    const llm = new MockProvider({ now: () => now });

    const first = await llm.complete(request('How long do the lasagne bake?'));
    expect(first.usage.cacheWriteTokens).toBeGreaterThan(9_000);
    expect(first.usage.cacheReadTokens).toBe(0);

    now += 60_000;
    const second = await llm.complete(request('Which recipes are vegetarian?'));
    expect(second.usage.cacheReadTokens).toBe(first.usage.cacheWriteTokens);
    expect(second.usage.cacheWriteTokens).toBe(0);
    expect(second.usage.simulated).toBe(true);
  });

  it('expires the cache after the TTL, so a quiet hour pays the write again', async () => {
    let now = 0;
    const llm = new MockProvider({ now: () => now });
    await llm.complete(request('first'));

    now += 5 * 60_000 + 1;
    const later = await llm.complete(request('second'));
    expect(later.usage.cacheReadTokens).toBe(0);
    expect(later.usage.cacheWriteTokens).toBeGreaterThan(9_000);
  });

  it('keeps reading while questions keep coming, because each read refreshes the entry', async () => {
    let now = 0;
    const llm = new MockProvider({ now: () => now });
    await llm.complete(request('q0'));
    for (let i = 1; i <= 5; i++) {
      now += 4 * 60_000;
      const r = await llm.complete(request(`q${i}`));
      expect(r.usage.cacheReadTokens).toBeGreaterThan(0);
    }
  });

  it('invalidates the cache when the recipe box changes', async () => {
    const llm = new MockProvider({ now: () => 0 });
    await llm.complete(request('q'));
    const edited = await llm.complete({
      ...request('q'),
      system: [{ text: 'You answer from the recipe box.' }, { text: `${book}!`, cache: true }],
    });
    expect(edited.usage.cacheReadTokens).toBe(0);
  });
});
