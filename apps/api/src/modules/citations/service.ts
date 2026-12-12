import type { PrismaClient } from '../../infrastructure/database/index.js';
import {
  visibleConversation,
  assertConversation,
} from '../conversations/access.js';
import { AppError } from '../errors.js';
export function createCitationService(db: PrismaClient) {
  return {
    async get(userId: string, id: string) {
      const citation = await db.citation.findFirst({
        where: {
          id,
          message: { conversation: visibleConversation(userId) },
          version: { document: { userId, deletedAt: null } },
        },
        include: {
          message: {
            select: {
              status: true,
              conversationId: true,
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
            },
          },
          version: {
            include: {
              document: {
                select: {
                  id: true,
                  activeVersionId: true,
                  deletedAt: true,
                  userId: true,
                },
              },
            },
          },
        },
      });
      if (!citation) throw new AppError(404, 'NOT_FOUND');
      const active =
        !citation.version.document.deletedAt &&
        citation.version.document.userId === userId &&
        citation.version.document.activeVersionId === citation.versionId &&
        citation.version.status === 'READY';
      const stale = citation.message.sources.some(
        (source) =>
          source.version.document.deletedAt ||
          source.version.document.userId !== userId ||
          source.version.document.activeVersionId !== source.versionId ||
          source.version.status !== 'READY',
      );
      await assertConversation(db, userId, citation.message.conversationId);
      return {
        id: citation.id,
        messageId: citation.messageId,
        citationIndex: citation.citationIndex,
        documentId: citation.version.documentId,
        versionId: citation.versionId,
        documentName: citation.documentName,
        versionNumber: citation.versionNumber,
        pageNumber: citation.pageNumber,
        quote: citation.quote,
        sourceAvailable:
          citation.sourceAvailable &&
          citation.chunkId !== null &&
          active &&
          !stale &&
          citation.message.status === 'ANSWERED',
      };
    },
  };
}
export type CitationService = ReturnType<typeof createCitationService>;
