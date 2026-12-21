import {
  ANSWER_RULES,
  costOf,
  estimateTokens,
  parseAnswer,
  sha256,
  type Answer,
  type LLMProvider,
  type PriceList,
  type Step,
} from '@fetch-or-remember/core';

export interface CagOptions {
  llm: LLMProvider;
  prices: PriceList;
  /**
   * Largest box, in estimated tokens, the pipeline will send. Above it the request would not fit
   * the model's context window (1M tokens for the current Claude models), so it refuses instead.
   */
  maxContextTokens?: number;
}

export class ContextTooLargeError extends Error {
  constructor(
    readonly tokens: number,
    readonly limit: number,
  ) {
    super(
      `The recipe box is about ${tokens} tokens, above the ${limit}-token limit: CAG cannot load it.`,
    );
    this.name = 'ContextTooLargeError';
  }
}

/**
 * The whole recipe box, serialised once into a stable block. Its version is the hash of its text:
 * any edit changes the version, and with it the cached prefix the provider holds.
 */
export interface KnowledgePack {
  text: string;
  version: string;
  estimatedTokens: number;
  cards: number;
}

export function buildKnowledgePack(cardTexts: string[]): KnowledgePack {
  const text = `RECIPE BOX (${cardTexts.length} cards)\n\n${cardTexts.join('\n\n')}`;
  return {
    text,
    version: sha256(text).slice(0, 12),
    estimatedTokens: estimateTokens(text),
    cards: cardTexts.length,
  };
}

/**
 * Cache-augmented generation: no search at all. Every question is sent with the whole box in
 * front of it, and the provider's prompt cache keeps that box "remembered" between questions,
 * so only the first question after a change (or after the cache expires) pays to read it in full.
 */
export class CagPipeline {
  readonly strategy = 'cag' as const;
  private pack?: KnowledgePack;
  private readonly limit: number;

  constructor(private readonly options: CagOptions) {
    this.limit = options.maxContextTokens ?? 950_000;
  }

  get knowledge(): KnowledgePack | undefined {
    return this.pack;
  }

  /** Loads (or reloads after an edit) the box. Nothing is sent yet: the next question pays the cache write. */
  load(cardTexts: string[]): KnowledgePack {
    const pack = buildKnowledgePack(cardTexts);
    if (pack.estimatedTokens > this.limit)
      throw new ContextTooLargeError(pack.estimatedTokens, this.limit);
    this.pack = pack;
    return pack;
  }

  async answer(question: string): Promise<Answer> {
    const pack = this.pack;
    if (!pack) throw new Error('Call load() before answer()');
    const { llm, prices } = this.options;
    const started = performance.now();
    const steps: Step[] = [
      {
        name: 'Context injection',
        detail: `whole box: ${pack.cards} cards, about ${pack.estimatedTokens} tokens, version ${pack.version}`,
        durationMs: 0,
      },
    ];

    const callStarted = performance.now();
    const completion = await llm.complete({
      // Stable content first and the cache breakpoint on the box: the question comes after it,
      // so every question shares the same cached prefix.
      system: [{ text: ANSWER_RULES }, { text: pack.text, cache: true }],
      user: question,
      maxTokens: 1000,
    });
    const { cacheReadTokens: read, cacheWriteTokens: write } = completion.usage;
    steps.push({
      name: 'Context synchronization',
      detail:
        read > 0
          ? `cache hit: ${read} tokens read from cache`
          : `cache miss: ${write} tokens written to cache`,
      durationMs: 0,
    });
    steps.push({
      name: 'Output generation',
      detail: `${completion.usage.outputTokens} tokens out`,
      durationMs: performance.now() - callStarted,
    });

    const parsed = parseAnswer(completion.text);
    return {
      strategy: this.strategy,
      text: completion.text,
      sources: parsed?.recipeIds ?? [],
      usage: completion.usage,
      costUsd: costOf(completion.usage, completion.model, prices),
      latencyMs: performance.now() - started,
      model: completion.model,
      steps,
    };
  }
}
