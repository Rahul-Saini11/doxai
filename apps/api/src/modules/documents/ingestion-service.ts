import type { PrismaClient } from '../../infrastructure/database/index.js';
import type { IngestionQueue } from '../../queues/ingestion.js';
import type { ApiConfig } from '../../config/env.js';
import { createUploadService } from './uploads.js';
import type { PrivateStorage } from '../../infrastructure/storage.js';
import { lockOwnedDocument } from './service.js';
import { admitIngestion } from './admission.js';
import { AppError } from '../errors.js';
import type { UploadInput } from './validation.js';

const versionMetadata = {
  id: true,
  documentId: true,
  versionNumber: true,
  status: true,
  pageCount: true,
  fileSize: true,
  errorMessage: true,
  createdAt: true,
} as const;
export function createDocumentIngestionService(
  db: PrismaClient,
  storage: PrivateStorage,
  queue: IngestionQueue,
  config: ApiConfig,
  consumeUpload: (userId: string) => Promise<void>,
) {
  const uploads = createUploadService(db, storage, config);
  const enqueue = async (versionId: string | null) => {
    if (!versionId) throw new AppError(409, 'UPLOAD_NOT_AVAILABLE');
    try {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          queue.ensure(versionId),
          new Promise<never>((_resolve, reject) => {
            deadline = setTimeout(
              () => reject(new Error('QUEUE_UNAVAILABLE')),
              3000,
            );
          }),
        ]);
      } finally {
        if (deadline) clearTimeout(deadline);
      }
    } catch {
      /* PENDING is a durable outbox; the worker reconciles Redis outages. */
    }
  };
  return {
    async reserve(userId: string, input: UploadInput) {
      await consumeUpload(userId);
      return uploads.reserve(userId, input);
    },
    async complete(userId: string, uploadId: string) {
      await consumeUpload(userId);
      const result = await uploads.finalize(userId, uploadId);
      await enqueue(result.versionId);
      return { ...result, status: 'ACCEPTED' };
    },
    async uploadStatus(userId: string, uploadId: string) {
      const intent = await db.uploadIntent.findFirst({
        where: { id: uploadId, userId },
        select: {
          id: true,
          documentId: true,
          versionId: true,
          status: true,
          expiresAt: true,
        },
      });
      if (!intent) throw new AppError(404, 'NOT_FOUND');
      if (
        intent.documentId &&
        !(await db.document.findFirst({
          where: { id: intent.documentId, userId, deletedAt: null },
          select: { id: true },
        }))
      )
        throw new AppError(404, 'NOT_FOUND');
      return intent;
    },
    async status(userId: string, documentId: string) {
      const document = await db.document.findFirst({
        where: { id: documentId, userId, deletedAt: null },
        select: { id: true, latestVersion: { select: versionMetadata } },
      });
      if (!document) throw new AppError(404, 'NOT_FOUND');
      return document;
    },
    async versions(userId: string, documentId: string) {
      const document = await db.document.findFirst({
        where: { id: documentId, userId, deletedAt: null },
        select: {
          versions: {
            select: versionMetadata,
            orderBy: { versionNumber: 'desc' },
            take: 50,
          },
        },
      });
      if (!document) throw new AppError(404, 'NOT_FOUND');
      return document.versions;
    },
    async retry(userId: string, documentId: string) {
      await consumeUpload(userId);
      const versionId = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
        await admitIngestion(tx, userId, config);
        await lockOwnedDocument(tx, documentId, userId);
        const document = await tx.document.findUniqueOrThrow({
          where: { id: documentId },
          include: { latestVersion: true },
        });
        const version = document.latestVersion;
        if (!version || version.status !== 'FAILED')
          throw new AppError(409, 'INGESTION_NOT_RETRYABLE');
        await tx.documentVersion.update({
          where: { id: version.id },
          data: {
            status: 'PENDING',
            ingestionRuns: 0,
            errorMessage: null,
            ingestionAttemptId: null,
            processingLeaseExpiresAt: null,
          },
        });
        return version.id;
      });
      await enqueue(versionId);
      return { documentId, versionId, status: 'ACCEPTED' };
    },
  };
}
export type DocumentIngestionService = ReturnType<
  typeof createDocumentIngestionService
>;
