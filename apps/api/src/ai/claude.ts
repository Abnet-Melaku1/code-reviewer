import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { Completion, LlmProvider } from './types.js';

/** Covers the model's thinking as well as its answer. */
const MAX_TOKENS = 16_000;
const TIMEOUT_MS = 5 * 60_000;

export class ClaudeLlm implements LlmProvider {
  private readonly client: Anthropic;

  constructor(readonly model: string, options: ClientOptions = {}) {
    this.client = new Anthropic({ timeout: TIMEOUT_MS, ...options });
  }

  async complete<T>(request: { system: string; user: string; schema: z.ZodType<T> }): Promise<Completion<T>> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: MAX_TOKENS,
      system: request.system,
      messages: [{ role: 'user', content: request.user }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(request.schema) },
      // Security code can trip a safety check by mistake; another Claude model then answers instead.
      // Haiku has no such fallback, so there a declined request fails the review.
      ...(this.model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    // Anything else is a refusal or an answer that was cut short, which must not pass as "no findings".
    if (response.stop_reason !== 'end_turn' || response.parsed_output === null) {
      throw new Error(`Claude gave no usable answer (${response.stop_reason})`);
    }
    return { value: response.parsed_output, tokensIn: response.usage.input_tokens, tokensOut: response.usage.output_tokens };
  }
}
