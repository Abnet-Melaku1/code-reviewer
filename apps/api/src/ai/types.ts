import type { z } from 'zod';

export interface EmbeddingsProvider {
  /** Documents are what we store; queries are what we search with. Some models embed them differently. */
  embed(texts: string[], purpose: 'document' | 'query'): Promise<number[][]>;
}

export interface Completion<T> {
  value: T;
  tokensIn: number;
  tokensOut: number;
}

export interface LlmProvider {
  readonly model: string;
  /** Returns data that has already been checked against `schema`, or throws. */
  complete<T>(request: { system: string; user: string; schema: z.ZodType<T> }): Promise<Completion<T>>;
}
