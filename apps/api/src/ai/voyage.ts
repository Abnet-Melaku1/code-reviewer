import { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '../core/schema.js';
import type { EmbeddingsProvider } from './types.js';

const responseSchema = z.object({ data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })) });

export class VoyageEmbeddings implements EmbeddingsProvider {
  constructor(private readonly apiKey: string, private readonly model = 'voyage-code-3') {}

  async embed(texts: string[], purpose: 'document' | 'query'): Promise<number[][]> {
    const response = await fetch('https://api.voyageai.com/v1/embeddings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: texts, model: this.model, input_type: purpose, output_dimension: EMBEDDING_DIMENSIONS }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Voyage embeddings failed with HTTP ${response.status}`);
    const { data } = responseSchema.parse(await response.json());
    return data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
  }
}
