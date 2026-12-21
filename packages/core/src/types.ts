/** The three strategies compared by the benchmark. */
export const STRATEGIES = ['rag-naive', 'rag-filtered', 'cag'] as const;
export type Strategy = (typeof STRATEGIES)[number];

export function isStrategy(value: string): value is Strategy {
  return (STRATEGIES as readonly string[]).includes(value);
}

/** Token counts for one model call, split the way the provider bills them. */
export interface Usage {
  /** Input tokens billed at the full price (not read from or written to a cache). */
  inputTokens: number;
  outputTokens: number;
  /** Input tokens written to the prompt cache (billed above the base input price). */
  cacheWriteTokens: number;
  /** Input tokens served from the prompt cache (billed far below the base input price). */
  cacheReadTokens: number;
  /** True when counts are estimates from the mock provider rather than real API numbers. */
  simulated: boolean;
}

export const EMPTY_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  simulated: false,
};

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    simulated: a.simulated || b.simulated,
  };
}

/**
 * One stage of a pipeline, named after the popular RAG/CAG diagram where it maps to one,
 * so the step log can be read side by side with that picture.
 */
export interface Step {
  name: string;
  detail: string;
  durationMs: number;
}

/** What every pipeline returns for one question. */
export interface Answer {
  strategy: Strategy;
  text: string;
  /** Ids of the recipes the answer says it relied on. */
  sources: string[];
  usage: Usage;
  costUsd: number;
  latencyMs: number;
  model: string;
  steps: Step[];
}
