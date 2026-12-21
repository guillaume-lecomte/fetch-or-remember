import {
  addUsage,
  ANSWER_RULES,
  costOf,
  EMPTY_USAGE,
  parseAnswer,
  type Answer,
  type LLMProvider,
  type PriceList,
  type Step,
  type Usage,
} from '@fetch-or-remember/core';
import type { Card } from './card.js';
import type { Embedder } from './embedder.js';
import { Filter, type Hit, type VectorStore } from './store.js';

export interface RagOptions {
  llm: LLMProvider;
  embedder: Embedder;
  store: VectorStore;
  prices: PriceList;
  /** `naive`: similarity search only. `filtered`: the model first turns the question into metadata filters. */
  mode: 'naive' | 'filtered';
  /** How many cards to put in front of the model. */
  k?: number;
  /** Cards less similar than this are dropped as noise. */
  minScore?: number;
}

const FILTER_RULES = `Turn a question about a family recipe box into search filters.
Reply with one JSON object and nothing else, using only these optional keys:
{"category": "breakfast" | "starter" | "main" | "dessert", "vegetarian": true | false, "owner": "<family member as written, e.g. Aunt Julie>", "maxTotalMinutes": <number>, "titleContains": "<dish name>"}
Only include a key when the question states that condition. Use {} when nothing applies.
Facts such as freezing, making ahead, resting time or secret ingredients are NOT filters.`;

function timed<T>(
  steps: Step[],
  name: string,
  detail: (value: T) => string,
  run: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  return run().then((value) => {
    steps.push({ name, detail: detail(value), durationMs: performance.now() - started });
    return value;
  });
}

/**
 * Retrieval-augmented generation: fetch the few cards closest to the question, then let the model
 * answer from those alone. Step names follow the popular RAG diagram where it has a real
 * counterpart.
 */
export class RagPipeline {
  private readonly k: number;
  private readonly minScore: number;

  constructor(private readonly options: RagOptions) {
    this.k = options.k ?? 8;
    this.minScore = options.minScore ?? 0.1;
  }

  get strategy() {
    return this.options.mode === 'naive' ? ('rag-naive' as const) : ('rag-filtered' as const);
  }

  /** Embeds and stores every card. Returns the time it took, the one-off cost of RAG. */
  async index(cards: Card[]): Promise<number> {
    const started = performance.now();
    await this.options.store.reset(this.options.embedder.dimensions);
    const vectors = await this.options.embedder.embed(cards.map((c) => c.text));
    await this.options.store.upsert(cards, vectors);
    return performance.now() - started;
  }

  /** A corrected card is re-embedded on its own: RAG's answer to freshness. */
  async update(card: Card): Promise<number> {
    const started = performance.now();
    const [vector] = await this.options.embedder.embed([card.text]);
    await this.options.store.upsert([card], [vector!]);
    return performance.now() - started;
  }

  async answer(question: string): Promise<Answer> {
    const { llm, embedder, store, prices } = this.options;
    const started = performance.now();
    const steps: Step[] = [];
    let usage: Usage = { ...EMPTY_USAGE };
    let cost = 0;

    let filter: Filter = {};
    if (this.options.mode === 'filtered') {
      filter = await timed(
        steps,
        'Query understanding',
        (f) => JSON.stringify(f),
        async () => {
          const completion = await llm.complete({
            system: [{ text: FILTER_RULES }],
            user: question,
            maxTokens: 300,
          });
          usage = addUsage(usage, completion.usage);
          cost += costOf(completion.usage, completion.model, prices);
          const start = completion.text.indexOf('{');
          const end = completion.text.lastIndexOf('}');
          try {
            const parsed = Filter.safeParse(JSON.parse(completion.text.slice(start, end + 1)));
            return parsed.success ? parsed.data : {};
          } catch {
            return {};
          }
        },
      );
    }

    const [vector] = await timed(
      steps,
      'Input encoding',
      () => `${embedder.name}, ${embedder.dimensions} dimensions`,
      () => embedder.embed([question]),
    );

    const hits = await timed(
      steps,
      'Information fetching',
      (h: Hit[]) => `${h.length} nearest cards`,
      () => store.search(vector!, this.k, filter),
    );

    const kept = await timed(
      steps,
      'Remove noise',
      (h: Hit[]) => `${h.length} kept above similarity ${this.minScore}`,
      async () => hits.filter((hit) => hit.score >= this.minScore),
    );

    let matching: number | undefined;
    if (this.options.mode === 'filtered' && Object.keys(filter).length > 0) {
      matching = await timed(
        steps,
        'Relevant context extraction',
        (n) => `${n} cards match the filters`,
        () => store.count(filter),
      );
    }

    const context = [
      matching !== undefined
        ? `The recipe box holds ${matching} cards matching ${JSON.stringify(filter)}; the ${kept.length} most relevant are below.`
        : `Below are the ${kept.length} cards of the recipe box closest to the question.`,
      ...kept.map((hit) => hit.card.text),
    ].join('\n\n');
    steps.push({
      name: 'Integration step',
      detail: `${kept.length} cards in the prompt`,
      durationMs: 0,
    });

    const completion = await timed(
      steps,
      'Response creation',
      (c) => `${c.usage.outputTokens} tokens out`,
      () =>
        llm.complete({
          system: [{ text: ANSWER_RULES }, { text: context }],
          user: question,
          maxTokens: 1000,
        }),
    );
    usage = addUsage(usage, completion.usage);
    cost += costOf(completion.usage, completion.model, prices);

    const parsed = parseAnswer(completion.text);
    return {
      strategy: this.strategy,
      text: completion.text,
      sources: parsed?.recipeIds ?? [],
      usage,
      costUsd: cost,
      latencyMs: performance.now() - started,
      model: completion.model,
      steps,
    };
  }
}
