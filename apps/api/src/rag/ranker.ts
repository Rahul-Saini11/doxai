import type { RetrievedChunk } from './retriever.js';
export function rankChunks(lists: RetrievedChunk[][], limit: number) {
  const scores = new Map<string, { chunk: RetrievedChunk; score: number }>();
  for (const list of lists)
    for (const [rank, chunk] of list.entries()) {
      const existing = scores.get(chunk.id);
      if (existing) existing.score += 1 / (60 + rank + 1);
      else scores.set(chunk.id, { chunk, score: 1 / (60 + rank + 1) });
    }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
    .slice(0, limit)
    .map((entry) => entry.chunk);
}
