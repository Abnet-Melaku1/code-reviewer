import OpenAI from 'openai';
import { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '../core/schema.js';
import type { Completion, EmbeddingsProvider, LlmProvider } from './types.js';

const REQUEST_TIMEOUT_MS = 90_000;

export class OpenAiEmbeddings implements EmbeddingsProvider {
  private readonly client: OpenAI;

  constructor(apiKey: string, private readonly model = 'text-embedding-3-large') {
    this.client = new OpenAI({ apiKey, timeout: REQUEST_TIMEOUT_MS });
  }

  async embed(texts: string[]): Promise<number[][]> {
    const response = await this.client.embeddings.create({ input: texts, model: this.model, dimensions: EMBEDDING_DIMENSIONS });
    return response.data.map((item) => item.embedding);
  }
}

export class OpenAiLlm implements LlmProvider {
  private readonly client: OpenAI;

  constructor(apiKey: string, readonly model: string) {
    this.client = new OpenAI({ apiKey, timeout: REQUEST_TIMEOUT_MS });
  }

  async complete<T>(request: { system: string; user: string; schema: z.ZodType<T> }): Promise<Completion<T>> {
    const { $schema: _, ...schema } = z.toJSONSchema(request.schema);
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
    });
    const message = response.choices[0]?.message;
    if (!message?.content) throw new Error(`The model returned no answer${message?.refusal ? `: ${message.refusal}` : ''}`);
    return {
      value: request.schema.parse(JSON.parse(message.content)),
      tokensIn: response.usage?.prompt_tokens ?? 0,
      tokensOut: response.usage?.completion_tokens ?? 0,
    };
  }
}
