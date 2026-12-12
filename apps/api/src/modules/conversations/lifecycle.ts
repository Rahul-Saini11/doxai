import type { Prisma } from '../../infrastructure/database/index.js';
import { AppError } from '../errors.js';

export async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
  if (!rows.length) throw new AppError(401, 'UNAUTHORIZED');
}
export async function lockConversation(
  tx: Prisma.TransactionClient,
  id: string,
  userId: string,
) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Conversation" WHERE id=${id}::uuid AND "userId"=${userId}::uuid FOR UPDATE`;
  if (!rows.length) throw new AppError(404, 'NOT_FOUND');
  return tx.conversation.findUniqueOrThrow({ where: { id } });
}
// The caller holds the user row. Answer commits and dependency writes also hold it,
// so the affected set cannot grow before conversation rows and then the document are locked.
export async function lockDependentConversations(
  tx: Prisma.TransactionClient,
  userId: string,
  documentId: string,
) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT DISTINCT c.id FROM "Conversation" c JOIN "Message" m ON m."conversationId"=c.id JOIN "MessageSource" s ON s."messageId"=m.id JOIN "DocumentVersion" v ON v.id=s."versionId" WHERE c."userId"=${userId}::uuid AND v."documentId"=${documentId}::uuid ORDER BY c.id`;
  for (const row of rows)
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id=${row.id}::uuid FOR UPDATE`;
}
export async function invalidateDocumentHistory(
  tx: Prisma.TransactionClient,
  documentId: string,
) {
  const messages = await tx.message.findMany({
    where: { sources: { some: { version: { documentId } } } },
    select: { id: true },
  });
  if (!messages.length) return;
  const ids = messages.map((message) => message.id);
  await tx.message.updateMany({
    where: {
      id: { in: ids },
      status: { in: ['ANSWERED', 'INSUFFICIENT_EVIDENCE'] },
    },
    data: { status: 'OUTDATED' },
  });
  await tx.citation.updateMany({
    where: { messageId: { in: ids } },
    data: { sourceAvailable: false },
  });
}
