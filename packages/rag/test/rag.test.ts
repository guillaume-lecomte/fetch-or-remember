import { describe, expect, it } from 'vitest';
import { MockProvider, type CompletionRequest, type PriceList } from '@fetch-or-remember/core';
import { generateRecipes, renderBox } from '@fetch-or-remember/dataset';
import {
  HashEmbedder,
  InMemoryVectorStore,
  PgVectorStore,
  RagPipeline,
  splitBox,
  type Embedder,
  type VectorStore,
} from '../src/index.js';

const prices: PriceList = {
  checkedAt: 'test',
  source: 'https://example.com',
  models: { mock: { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 } },
};
const box = generateRecipes(200);
const cards = splitBox(renderBox(box));

/** Test-only embedder: one dimension per recipe title, so retrieval is exact and the test checks the pipeline, not the model. */
const titleEmbedder: Embedder = {
  name: 'titles',
  dimensions: box.length,
  embed: async (texts) =>
    texts.map((text) => {
      const v = box.map((r) => (text.includes(r.title) ? 1 : 0));
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    }),
};

describe('splitBox', () => {
  it('reads every card and its header metadata', () => {
    expect(cards).toHaveLength(200);
    const first = cards[0]!;
    const truth = box[0]!;
    expect(first.id).toBe(truth.id);
    expect(first.metadata).toEqual({
      category: truth.category,
      servings: truth.servings,
      prepMinutes: truth.prepMinutes,
      cookMinutes: truth.cookMinutes,
      vegetarian: truth.vegetarian,
      owner: truth.owner,
    });
  });
});

function stores(): [string, () => VectorStore][] {
  const list: [string, () => VectorStore][] = [['memory', () => new InMemoryVectorStore()]];
  if (process.env.DATABASE_URL)
    list.push(['pgvector', () => new PgVectorStore(process.env.DATABASE_URL!)]);
  return list;
}

describe.each(stores())('RagPipeline on %s', (_name, makeStore) => {
  it('naive mode puts the card asked about in the prompt', async () => {
    const seen: CompletionRequest[] = [];
    const llm = new MockProvider({
      respond: (r) => (seen.push(r), '{"answer":"40","recipeIds":[],"inBox":true}'),
    });
    const store = makeStore();
    const rag = new RagPipeline({
      llm,
      embedder: titleEmbedder,
      store,
      prices,
      mode: 'naive',
      k: 5,
    });
    await rag.index(cards);

    const target = box[17]!;
    const answer = await rag.answer(`How many minutes does ${target.title} need to cook?`);
    expect(seen[0]!.system[1]!.text).toContain(`[${target.id}]`);
    expect(answer.strategy).toBe('rag-naive');
    expect(answer.steps.map((s) => s.name)).toEqual([
      'Input encoding',
      'Information fetching',
      'Remove noise',
      'Integration step',
      'Response creation',
    ]);
    await store.close();
  });

  it('filtered mode applies the filters the model extracted and reports the exact count', async () => {
    const seen: CompletionRequest[] = [];
    const llm = new MockProvider({
      respond: (r) => {
        seen.push(r);
        return seen.length === 1
          ? '{"category":"dessert","vegetarian":true}'
          : '{"answer":"?","recipeIds":[]}';
      },
    });
    const store = makeStore();
    const rag = new RagPipeline({
      llm,
      embedder: new HashEmbedder(),
      store,
      prices,
      mode: 'filtered',
      k: 5,
    });
    await rag.index(cards);

    const answer = await rag.answer('How many vegetarian dessert recipes are there?');
    const expected = box.filter((r) => r.category === 'dessert' && r.vegetarian).length;
    const context = seen[1]!.system[1]!.text;
    expect(context).toContain(`holds ${expected} cards matching`);
    expect(context).not.toMatch(/Category: (main|starter|breakfast)/);
    expect(answer.usage.simulated).toBe(true);
    await store.close();
  });

  it('falls back to no filter when the model returns something unusable', async () => {
    const llm = new MockProvider({ respond: () => 'not json' });
    const store = makeStore();
    const rag = new RagPipeline({
      llm,
      embedder: new HashEmbedder(),
      store,
      prices,
      mode: 'filtered',
    });
    await rag.index(cards);
    const answer = await rag.answer('Anything?');
    expect(answer.steps[0]).toMatchObject({ name: 'Query understanding', detail: '{}' });
    expect(answer.sources).toEqual([]);
    await store.close();
  });

  it('re-embeds a single card on update', async () => {
    const store = makeStore();
    const rag = new RagPipeline({
      llm: new MockProvider(),
      embedder: new HashEmbedder(),
      store,
      prices,
      mode: 'naive',
    });
    await rag.index(cards);
    const edited = { ...cards[3]!, text: cards[3]!.text.replace(/Cook \d+ min/, 'Cook 999 min') };
    await rag.update(edited);
    const [vector] = await new HashEmbedder().embed([edited.text]);
    const [hit] = await store.search(vector!, 1);
    expect(hit!.card.text).toContain('Cook 999 min');
    await store.close();
  });
});
