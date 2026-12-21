import { sha256 } from './hash.js';
import type { Completion, CompletionRequest, LLMProvider } from './llm.js';
import { estimateTokens } from './tokens.js';

export interface MockProviderOptions {
  /** How long a cached prefix stays warm, in milliseconds. Mirrors the API's 5-minute default. */
  cacheTtlMs?: number;
  /** Clock, injectable so tests and the traffic simulation control time. */
  now?: () => number;
  /** Builds the answer text. Defaults to a deterministic placeholder. */
  respond?: (request: CompletionRequest) => string;
}

/**
 * A deterministic stand-in for a real model. It does not understand anything: its answers are
 * placeholders, so accuracy numbers from it mean nothing. What it does reproduce faithfully is
 * the prompt-cache bookkeeping (write on first use, read while warm, expire after the TTL), so
 * cost and cache behaviour can be tested without an API key. All counts are flagged `simulated`.
 */
export class MockProvider implements LLMProvider {
  readonly name = 'mock';
  private readonly cache = new Map<string, number>();
  private readonly ttl: number;
  private readonly now: () => number;
  private readonly respond: (request: CompletionRequest) => string;

  constructor(options: MockProviderOptions = {}) {
    this.ttl = options.cacheTtlMs ?? 5 * 60_000;
    this.now = options.now ?? Date.now;
    this.respond = options.respond ?? (() => 'MOCK ANSWER');
  }

  async complete(request: CompletionRequest): Promise<Completion> {
    const now = this.now();
    let cachedPrefix = '';
    let prefix = '';
    let cacheable = 0;
    let read = 0;
    let write = 0;

    for (const block of request.system) {
      prefix += block.text;
      if (!block.cache) continue;
      const key = sha256(prefix);
      const tokens = estimateTokens(prefix) - estimateTokens(cachedPrefix);
      const expiresAt = this.cache.get(key);
      if (expiresAt !== undefined && expiresAt > now) read += tokens;
      else write += tokens;
      // A read refreshes the entry, as the API does.
      this.cache.set(key, now + this.ttl);
      cachedPrefix = prefix;
      cacheable += tokens;
    }

    const allSystem = request.system.map((b) => b.text).join('');
    const uncached = estimateTokens(allSystem) - cacheable + estimateTokens(request.user);
    const text = this.respond(request);
    return {
      text,
      model: 'mock',
      latencyMs: 0,
      usage: {
        inputTokens: Math.max(0, uncached),
        outputTokens: estimateTokens(text),
        cacheWriteTokens: write,
        cacheReadTokens: read,
        simulated: true,
      },
    };
  }
}
