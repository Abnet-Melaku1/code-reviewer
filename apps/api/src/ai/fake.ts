import type { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '../core/schema.js';
import type { Completion, EmbeddingsProvider, LlmProvider } from './types.js';

/** Hashes words into buckets, so texts sharing words are close. Enough to run search without a key. */
export class FakeEmbeddings implements EmbeddingsProvider {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      vector[0] = 0.01; // cosine distance is undefined for an all-zero vector
      for (const word of text.toLowerCase().match(/[a-z0-9_]+/g) ?? []) {
        let hash = 0;
        for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
        const bucket = hash % EMBEDDING_DIMENSIONS;
        vector[bucket] = (vector[bucket] ?? 0) + 1;
      }
      return vector;
    });
  }
}

/** Runs the whole flow without a key: leaves one clearly labelled note on the first added line. */
export class FakeLlm implements LlmProvider {
  readonly model = 'fake';

  async complete<T>(request: { user: string; schema: z.ZodType<T> }): Promise<Completion<T>> {
    const line = /^ *(\d+) \+/m.exec(request.user)?.[1];
    const comments = line
      ? [{
          line: Number(line), side: 'right', severity: 'nit', suggested_patch: null, chunk_ids: [], convention_ids: [],
          body: 'Demo note: no AI model is configured, so this comment only shows where a finding would appear.',
        }]
      : [];
    return { value: request.schema.parse({ comments }), tokensIn: 0, tokensOut: 0 };
  }
}
