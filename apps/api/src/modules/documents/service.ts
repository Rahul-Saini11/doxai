import type {
  PrismaClient,
  Prisma,
} from '../../infrastructure/database/index.js';
import type { PrivateStorage } from '../../infrastructure/storage.js';
import { AppError } from '../errors.js';

export async function lockOwnedDocument(
  tx: Prisma.TransactionClient,
  id: string,
  userId: string,
) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Document" WHERE id = ${id}::uuid AND "userId" = ${userId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND');
}
const metadata = {
  id: true,
  name: true,
  activeVersionId: true,
  latestVersionId: true,
  createdAt: true,
  updatedAt: true,
  latestVersion: {
    select: {
      id: true,
      versionNumber: true,
      status: true,
      fileSize: true,
      pageCount: true,
      errorMessage: true,
      createdAt: true,
    },
  },
} as const;
export function createDocumentService(
  db: PrismaClient,
  storage: PrivateStorage,
  ttl: number,
  consumeGrant: (userId: string) => Promise<void> = async () => {},
) {
  return {
    list: (userId: string) =>
      db.document.findMany({
        where: { userId, deletedAt: null },
        select: metadata,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    async get(userId: string, id: string) {
      const document = await db.document.findFirst({
        where: { id, userId, deletedAt: null },
        select: metadata,
      });
      if (!document) throw new AppError(404, 'NOT_FOUND');
      return document;
    },
    async file(userId: string, id: string) {
      const authorized = await db.$transaction(async (tx) => {
        await lockOwnedDocument(tx, id, userId);
        const document = await tx.document.findUniqueOrThrow({
          where: { id },
          include: { activeVersion: true },
        });
        if (
          !document.activeVersion ||
          document.activeVersion.status !== 'READY'
        )
          throw new AppError(409, 'DOCUMENT_NOT_READY');
        return {
          key: document.activeVersion.storageKey,
          versionId: document.activeVersion.storageVersionId,
          documentVersionId: document.activeVersion.id,
          at: new Date(),
        };
      });
      await consumeGrant(userId);
      let url: string;
      try {
        url = await storage.downloadGrant(
          authorized.key,
          authorized.versionId,
          authorized.at,
        );
      } catch {
        throw new AppError(503, 'STORAGE_UNAVAILABLE');
      }
      if (Date.now() >= authorized.at.getTime() + ttl * 1000)
        throw new AppError(503, 'STORAGE_UNAVAILABLE');
      return {
        url,
        versionId: authorized.documentVersionId,
        expiresAt: new Date(authorized.at.getTime() + ttl * 1000).toISOString(),
      };
    },
  };
}
export type DocumentService = ReturnType<typeof createDocumentService>;
