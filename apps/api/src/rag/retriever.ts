import { Prisma, type PrismaClient } from '../infrastructure/database/index.js';
import type { ChatConfig } from '../config/chat.js';

export interface RetrievedChunk {
  id: string;
  versionId: string;
  documentId: string;
  documentName: string;
  versionNumber: number;
  pageNumber: number;
  content: string;
  tokenCount: number;
  distance: number;
}
export function createRetriever(db: PrismaClient, config: ChatConfig) {
  return async (
    userId: string,
    versions: string[],
    question: string,
    embedding: number[],
  ) => {
    if (!versions.length)
      return {
        semantic: [] as RetrievedChunk[],
        keyword: [] as RetrievedChunk[],
      };
    if (
      embedding.length !== 1536 ||
      embedding.some((value) => !Number.isFinite(value)) ||
      embedding.every((value) => value === 0)
    )
      throw new Error('INVALID_QUERY_EMBEDDING');
    const scope = Prisma.sql`d."userId"=${userId}::uuid AND d."deletedAt" IS NULL AND d."activeVersionId"=v.id AND v.status='READY' AND v.id IN (${Prisma.join(versions.map((id) => Prisma.sql`${id}::uuid`))})`;
    const fields = Prisma.sql`ch.id,ch."versionId",v."documentId",d.name AS "documentName",v."versionNumber",ch."pageNumber",ch.content,ch."tokenCount"`;
    const vector = JSON.stringify(embedding);
    const [semantic, keyword] = await Promise.all([
      db.$queryRaw<RetrievedChunk[]>(
        Prisma.sql`SELECT ${fields},(ch.embedding <=> ${vector}::vector)::float8 AS distance FROM "DocumentChunk" ch JOIN "DocumentVersion" v ON v.id=ch."versionId" JOIN "Document" d ON d.id=v."documentId" WHERE ${scope} AND (ch.embedding <=> ${vector}::vector)<=${config.SEMANTIC_MAX_DISTANCE} ORDER BY ch.embedding <=> ${vector}::vector,ch.id LIMIT ${config.RETRIEVAL_TOP_K}`,
      ),
      db.$queryRaw<RetrievedChunk[]>(
        Prisma.sql`SELECT ${fields},0::float8 AS distance FROM "DocumentChunk" ch JOIN "DocumentVersion" v ON v.id=ch."versionId" JOIN "Document" d ON d.id=v."documentId" CROSS JOIN (SELECT websearch_to_tsquery('english',${question}) AS query) q WHERE ${scope} AND ch."searchVector" @@ q.query ORDER BY ts_rank_cd(ch."searchVector",q.query) DESC,ch.id LIMIT ${config.RETRIEVAL_TOP_K}`,
      ),
    ]);
    return { semantic, keyword };
  };
}
