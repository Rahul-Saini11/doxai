import {
  Prisma,
  type PrismaClient,
} from '../../infrastructure/database/index.js';
import { AppError } from '../errors.js';

export type Database = PrismaClient | Prisma.TransactionClient;
// Deleted sources hide the whole dependent conversation, including indirect history dependencies.
export function visibleConversation(userId: string) {
  return {
    userId,
    messages: {
      none: {
        sources: {
          some: {
            version: {
              document: {
                OR: [{ deletedAt: { not: null } }, { userId: { not: userId } }],
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.ConversationWhereInput;
}
export async function assertConversation(
  db: Database,
  userId: string,
  id: string,
) {
  if (
    !(await db.conversation.findFirst({
      where: { id, ...visibleConversation(userId) },
      select: { id: true },
    }))
  )
    throw new AppError(404, 'NOT_FOUND');
}
export async function messageViews(
  db: Database,
  userId: string,
  ids: string[],
) {
  const messages = await db.message.findMany({
    where: { id: { in: ids }, conversation: visibleConversation(userId) },
    include: {
      conversation: { select: { turnLeaseExpiresAt: true } },
      sources: {
        include: {
          version: {
            include: {
              document: {
                select: {
                  activeVersionId: true,
                  deletedAt: true,
                  userId: true,
                },
              },
            },
          },
        },
      },
      citations: {
        orderBy: { citationIndex: 'asc' },
        include: {
          version: {
            include: {
              document: {
                select: {
                  activeVersionId: true,
                  deletedAt: true,
                  userId: true,
                },
              },
            },
          },
        },
      },
    },
  });
  return messages.map((message) => {
    const active = (version: (typeof message.sources)[number]['version']) =>
      version.status === 'READY' &&
      !version.document.deletedAt &&
      version.document.userId === userId &&
      version.document.activeVersionId === version.id;
    const stale = message.sources.some((source) => !active(source.version));
    const expired =
      message.status === 'PENDING' &&
      (!message.conversation.turnLeaseExpiresAt ||
        message.conversation.turnLeaseExpiresAt <= new Date());
    const status =
      stale && ['ANSWERED', 'INSUFFICIENT_EVIDENCE'].includes(message.status)
        ? 'OUTDATED'
        : expired
          ? 'FAILED'
          : message.status;
    return {
      id: message.id,
      conversationId: message.conversationId,
      role: message.role,
      content: message.content,
      status,
      requestId: message.requestId,
      turnNumber: message.turnNumber,
      position: message.position,
      errorCode: expired ? 'TURN_EXPIRED' : message.errorCode,
      createdAt: message.createdAt,
      citations: message.citations.map((citation) => ({
        id: citation.id,
        citationIndex: citation.citationIndex,
        versionId: citation.versionId,
        documentName: citation.documentName,
        versionNumber: citation.versionNumber,
        pageNumber: citation.pageNumber,
        quote: citation.quote,
        sourceAvailable:
          status !== 'OUTDATED' &&
          citation.sourceAvailable &&
          citation.chunkId !== null &&
          active(citation.version),
      })),
    };
  });
}
