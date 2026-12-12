import OpenAI from 'openai';
import type { WorkerConfig } from '../config/ingestion.js';
import { IngestionError } from './types.js';
export function createEmbeddings(
  config: Pick<WorkerConfig, 'OPENAI_API_KEY' | 'OPENAI_EMBEDDING_MODEL'>,
  timeoutMs = 20000,
) {
  const client = new OpenAI({
    apiKey: config.OPENAI_API_KEY,
    maxRetries: 0,
    timeout: timeoutMs,
  });
  return async (input: string[], signal: AbortSignal): Promise<number[][]> => {
    if (config.OPENAI_API_KEY.startsWith('REPLACE_'))
      throw new IngestionError('EMBEDDING_NOT_CONFIGURED');
    try {
      const response = await client.embeddings.create(
        {
          model: config.OPENAI_EMBEDDING_MODEL,
          input,
          dimensions: 1536,
          encoding_format: 'float',
        },
        { signal },
      );
      const sorted = [...response.data].sort((a, b) => a.index - b.index);
      if (
        sorted.length !== input.length ||
        sorted.some(
          (d, i) =>
            d.index !== i ||
            d.embedding.length !== 1536 ||
            d.embedding.some((n) => !Number.isFinite(n)),
        )
      )
        throw new IngestionError('INVALID_EMBEDDING_RESPONSE', false);
      return sorted.map((d) => d.embedding);
    } catch (error) {
      if (error instanceof IngestionError) throw error;
      const permanent =
        error instanceof OpenAI.APIError &&
        [400, 401, 403, 404, 422].includes(error.status ?? 0);
      throw new IngestionError(
        permanent ? 'EMBEDDING_REJECTED' : 'EMBEDDING_UNAVAILABLE',
        permanent,
      );
    }
  };
}
