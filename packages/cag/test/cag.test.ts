import { describe, expect, it } from 'vitest';
import { MockProvider, type CompletionRequest, type PriceList } from '@fetch-or-remember/core';
import { applyEdit, generateRecipes, renderRecipe } from '@fetch-or-remember/dataset';
import { CagPipeline, ContextTooLargeError } from '../src/index.js';

const prices: PriceList = {
  checkedAt: 'test',
  source: 'https://example.com',
  models: { mock: { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 } },
};
const box = generateRecipes(200);
const texts = box.map(renderRecipe);

describe('CagPipeline', () => {
  it('sends the whole box with a cache breakpoint, before the question', async () => {
    const seen: CompletionRequest[] = [];
    const cag = new CagPipeline({
      llm: new MockProvider({ respond: (r) => (seen.push(r), '{}') }),
      prices,
    });
    cag.load(texts);
    await cag.answer('How many recipes freeze well?');
    const [rules, pack] = seen[0]!.system;
    expect(rules!.cache).toBeFalsy();
    expect(pack!.cache).toBe(true);
    for (const r of box) expect(pack!.text).toContain(`[${r.id}]`);
    expect(seen[0]!.user).toBe('How many recipes freeze well?');
  });

  it('pays the cache write once, then reads: the second question is much cheaper', async () => {
    let now = 0;
    const cag = new CagPipeline({ llm: new MockProvider({ now: () => now }), prices });
    cag.load(texts);
    const first = await cag.answer('q1');
    now += 30_000;
    const second = await cag.answer('q2');
    expect(first.steps[1]!.detail).toMatch(/cache miss/);
    expect(second.steps[1]!.detail).toMatch(/cache hit/);
    expect(second.costUsd).toBeLessThan(first.costUsd / 10);
  });

  it('an edited recipe changes the version and costs a new cache write', async () => {
    const cag = new CagPipeline({ llm: new MockProvider({ now: () => 0 }), prices });
    const before = cag.load(texts);
    await cag.answer('q1');
    const edited = applyEdit(box, { recipeId: box[5]!.id, field: 'cookMinutes', value: 99 });
    const after = cag.load(edited.map(renderRecipe));
    expect(after.version).not.toBe(before.version);
    const answer = await cag.answer('q2');
    expect(answer.steps[1]!.detail).toMatch(/cache miss/);
  });

  it('refuses a box that cannot fit in the context window', () => {
    const cag = new CagPipeline({ llm: new MockProvider(), prices, maxContextTokens: 10_000 });
    expect(() => cag.load(texts)).toThrow(ContextTooLargeError);
  });
});
