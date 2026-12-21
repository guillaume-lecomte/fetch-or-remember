import Anthropic from '@anthropic-ai/sdk';
import type { Completion, CompletionRequest, LLMProvider } from './llm.js';
import { ProviderError } from './llm.js';

export interface AnthropicProviderOptions {
  model?: string;
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  client?: Anthropic;
}

/**
 * Calls Claude through the official SDK. System blocks marked `cache` get a `cache_control`
 * breakpoint: that is how CAG keeps the whole recipe box warm between questions.
 *
 * Server-side fallbacks are on: if the model declines, the API re-runs the request on a
 * fallback model inside the same call. The model that actually answered is returned, so the
 * benchmark can flag such answers instead of mixing them silently with the others.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly effort: NonNullable<AnthropicProviderOptions['effort']>;

  constructor(options: AnthropicProviderOptions = {}) {
    this.client = options.client ?? new Anthropic();
    this.model = options.model ?? 'claude-opus-5-5';
    this.effort = options.effort ?? 'low';
  }

  async complete(request: CompletionRequest): Promise<Completion> {
    const started = performance.now();
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: request.maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: this.effort },
        system: request.system.map((block) =>
          block.cache
            ? {
                type: 'text' as const,
                text: block.text,
                cache_control: { type: 'ephemeral' as const },
              }
            : { type: 'text' as const, text: block.text },
        ),
        messages: [{ role: 'user', content: request.user }],
      });
    } catch (error) {
      if (
        error instanceof Anthropic.RateLimitError ||
        error instanceof Anthropic.InternalServerError
      ) {
        throw new ProviderError(error.message, true, { cause: error });
      }
      if (error instanceof Anthropic.APIError) {
        throw new ProviderError(`API error ${String(error.status)}: ${error.message}`, false, {
          cause: error,
        });
      }
      throw error;
    }

    if (response.stop_reason === 'refusal') {
      throw new ProviderError(
        `The model declined (${response.stop_details?.category ?? 'no category'})`,
        false,
      );
    }

    const text = response.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    const usage = response.usage;
    return {
      text,
      model: response.model,
      latencyMs: performance.now() - started,
      usage: {
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
        cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        simulated: false,
      },
    };
  }
}
