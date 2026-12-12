import type { PrismaClient } from '../../infrastructure/database/index.js';
import type { ChatConfig } from '../../config/chat.js';
import type { HistoryTurn } from '../../rag/generator.js';

export async function loadHistory(
  db: PrismaClient,
  userId: string,
  conversationId: string,
  config: ChatConfig,
  selection: string[] | undefined,
) {
  if (!config.CHAT_HISTORY_TURNS) return [];
  const turns = await db.$queryRaw<
    (HistoryTurn & { turnNumber: number })[]
  >`SELECT u.content AS question,m.content AS answer,m."turnNumber",ARRAY(SELECT s."versionId"::text FROM "MessageSource" s WHERE s."messageId"=m.id ORDER BY s."versionId") AS "versionIds" FROM "Message" m JOIN "Message" u ON u.id=m."userMessageId" AND u."conversationId"=m."conversationId" AND u.role='USER' JOIN "Conversation" c ON c.id=m."conversationId" WHERE c.id=${conversationId}::uuid AND c."userId"=${userId}::uuid AND m.role='ASSISTANT' AND m.status IN ('ANSWERED','INSUFFICIENT_EVIDENCE') AND u.status IN ('ANSWERED','INSUFFICIENT_EVIDENCE') AND NOT EXISTS (SELECT 1 FROM "MessageSource" s JOIN "DocumentVersion" v ON v.id=s."versionId" JOIN "Document" d ON d.id=v."documentId" WHERE s."messageId"=m.id AND (v.status!='READY' OR d."deletedAt" IS NOT NULL OR d."userId"!=${userId}::uuid OR d."activeVersionId" IS DISTINCT FROM v.id)) ORDER BY m."turnNumber" DESC LIMIT 20`;
  const history: HistoryTurn[] = [];
  let bytes = 0;
  for (const turn of turns) {
    if (selection && turn.versionIds.some((id) => !selection.includes(id)))
      continue;
    const size = Buffer.byteLength(
      JSON.stringify({ question: turn.question, answer: turn.answer }),
    );
    if (bytes + size > config.CHAT_MAX_HISTORY_BYTES) continue;
    history.push({
      question: turn.question,
      answer: turn.answer,
      versionIds: turn.versionIds,
    });
    bytes += size;
    if (history.length >= config.CHAT_HISTORY_TURNS) break;
  }
  return history.reverse();
}
