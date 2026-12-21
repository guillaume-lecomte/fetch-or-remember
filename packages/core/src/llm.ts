import type { Usage } from './types.js';

/** A block of the system prompt. `cache` marks the end of a prefix the provider may cache. */
export interface SystemBlock {
  text: string;
  cache?: boolean;
}

export interface CompletionRequest {
  system: SystemBlock[];
  user: string;
  maxTokens: number;
}

export interface Completion {
  text: string;
  usage: Usage;
  /** The model that actually produced the text (may differ from the requested one after a fallback). */
  model: string;
  latencyMs: number;
}

/** The only thing the pipelines know about a model. */
export interface LLMProvider {
  readonly name: string;
  complete(request: CompletionRequest): Promise<Completion>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ProviderError';
  }
}
