import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../infrastructure/database/index.js';
import { validateUploadInput, type UploadInput } from './validation.js';
import {
  lockDependentConversations,
  invalidateDocumentHistory,
} from '../conversations/lifecycle.js';
import { admitIngestion } from './admission.js';
import { AppError } from '../errors.js';
import { lockOwnedDocument } from './service.js';
import type { PrivateStorage } from '../../infrastructure/storage.js';
import type { ApiConfig } from '../../config/env.js';

// S3 calls run outside lifecycle locks; durable intents account for partial copies.
export function createUploadService(
  db: PrismaClient,
  storage: PrivateStorage,
  config: ApiConfig,
) {
  return {
    async reserve(userId: string, rawInput: UploadInput) {
      const input = validateUploadInput(rawInput, config.MAX_FILE_SIZE_BYTES);
      const intent = await db.$transaction(async (tx) => {
        // Per-user reservation serialization, followed by document/version locks.
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        const existing = await tx.uploadIntent.findUnique({
          where: {
            userId_idempotencyKey: {
              userId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (existing) {
          if (
            existing.expectedSha256 !== input.sha256 ||
            existing.expectedSize !== input.size ||
            existing.documentName !== input.name ||
            existing.documentId !== (input.documentId ?? null)
          )
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT');
          if (existing.status !== 'ISSUED' || existing.expiresAt <= new Date())
            throw new AppError(409, 'UPLOAD_NOT_AVAILABLE');
          return existing;
        }
        await admitIngestion(tx, userId, config);
        if (input.documentId)
          await lockOwnedDocument(tx, input.documentId, userId);
        else {
          const documents = await tx.document.count({
            where: { userId, deletedAt: null },
          });
          const reservations = await tx.uploadIntent.count({
            where: {
              userId,
              documentId: null,
              OR: [
                { status: 'ISSUED', expiresAt: { gt: new Date() } },
                { status: 'FINALIZING' },
              ],
            },
          });
          if (documents + reservations >= config.MAX_DOCUMENTS_PER_USER)
            throw new AppError(409, 'DOCUMENT_QUOTA');
        }
        const id = randomUUID();
        const expiresAt = new Date(
          Date.now() + config.UPLOAD_GRANT_TTL_SECONDS * 1000,
        );
        return tx.uploadIntent.create({
          data: {
            id,
            userId,
            documentId: input.documentId ?? null,
            idempotencyKey: input.idempotencyKey,
            documentName: input.name,
            stagingKey: `staging/${userId}/${id}.pdf`,
            canonicalKey: `documents/${userId}/${id}.pdf`,
            expectedSize: input.size,
            expectedContentType: input.contentType,
            expectedSha256: input.sha256,
            expiresAt,
            cleanupAfter: new Date(expiresAt.getTime() + 300000),
          },
        });
      });
      // Grants are issued after the durable reservation. Never extend its original expiry on retry.
      if (intent.expiresAt.getTime() - Date.now() < 1000)
        throw new AppError(409, 'UPLOAD_ALREADY_ISSUED');
      let grant: Awaited<ReturnType<PrivateStorage['uploadGrant']>>;
      try {
        grant = await storage.uploadGrant(
          intent.stagingKey,
          intent.expectedSize,
          intent.expiresAt,
        );
      } catch {
        throw new AppError(503, 'STORAGE_UNAVAILABLE');
      }
      return {
        uploadId: intent.id,
        expiresAt: intent.expiresAt,
        ...grant,
      };
    },
    finalize: createUploadFinalizer(db, storage),
  };
}

export function createUploadFinalizer(
  db: PrismaClient,
  storage: PrivateStorage,
) {
  return async function finalize(userId: string, uploadId: string) {
    const claim = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      let intent = await tx.uploadIntent.findFirst({
        where: { id: uploadId, userId },
      });
      if (!intent) throw new AppError(404, 'NOT_FOUND');
      if (intent.documentId)
        await lockOwnedDocument(tx, intent.documentId, userId);
      if (intent.status === 'COMPLETED') return { intent, attempt: null };
      if (
        !['ISSUED', 'FINALIZING'].includes(intent.status) ||
        (intent.expiresAt <= new Date() &&
          !(
            intent.status === 'FINALIZING' &&
            intent.sourceETag &&
            intent.cleanupAfter > new Date()
          ))
      )
        throw new AppError(409, 'UPLOAD_NOT_AVAILABLE');
      if (
        intent.status === 'FINALIZING' &&
        intent.leaseExpiresAt &&
        intent.leaseExpiresAt > new Date()
      )
        throw new AppError(409, 'UPLOAD_BUSY');
      const attempt = randomUUID();
      intent = await tx.uploadIntent.update({
        where: { id: uploadId },
        data: {
          status: 'FINALIZING',
          finalizeAttemptId: attempt,
          leaseExpiresAt: new Date(Date.now() + 30000),
        },
      });
      return { intent, attempt };
    });
    if (!claim.attempt)
      return {
        versionId: claim.intent.versionId,
        documentId: claim.intent.documentId,
      };
    const { intent, attempt } = claim;
    try {
      let source = {
        etag: intent.sourceETag,
        versionId: intent.sourceStorageVersionId,
        size: intent.expectedSize,
        contentType: intent.expectedContentType,
      };
      if (!source.etag) {
        const observed = await storage.head(intent.stagingKey);
        if (
          observed.size !== intent.expectedSize ||
          observed.contentType !== 'application/pdf'
        )
          throw new AppError(400, 'INVALID_UPLOAD');
        const updated = await db.uploadIntent.updateMany({
          where: {
            id: uploadId,
            finalizeAttemptId: attempt,
            status: 'FINALIZING',
            leaseExpiresAt: { gt: new Date() },
          },
          data: {
            sourceETag: observed.etag,
            sourceStorageVersionId: observed.versionId,
          },
        });
        if (updated.count !== 1) throw new AppError(409, 'STALE_ATTEMPT');
        source = observed;
      }
      if (!source.etag) throw new AppError(409, 'INVALID_UPLOAD');
      const storageVersionId = await storage.freeze(
        intent.stagingKey,
        intent.canonicalKey,
        { ...source, etag: source.etag },
      );
      return await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        if (intent.documentId) {
          await lockDependentConversations(tx, userId, intent.documentId);
          await lockOwnedDocument(tx, intent.documentId, userId);
        }
        const current = await tx.uploadIntent.findUniqueOrThrow({
          where: { id: uploadId },
        });
        if (
          current.status !== 'FINALIZING' ||
          current.finalizeAttemptId !== attempt ||
          !current.leaseExpiresAt ||
          current.leaseExpiresAt <= new Date()
        )
          throw new AppError(409, 'STALE_ATTEMPT');
        const document = intent.documentId
          ? await tx.document.findUniqueOrThrow({
              where: { id: intent.documentId },
            })
          : await tx.document.create({
              data: { userId, name: intent.documentName },
            });
        const latest = await tx.documentVersion.aggregate({
          where: { documentId: document.id },
          _max: { versionNumber: true },
        });
        const version = await tx.documentVersion.create({
          data: {
            documentId: document.id,
            versionNumber: (latest._max.versionNumber ?? 0) + 1,
            storageKey: intent.canonicalKey,
            storageVersionId,
            fileHash: intent.expectedSha256,
            fileSize: intent.expectedSize,
          },
        });
        if (intent.documentId) await invalidateDocumentHistory(tx, document.id);
        await tx.document.update({
          where: { id: document.id },
          data: { latestVersionId: version.id, activeVersionId: null },
        });
        await tx.uploadIntent.update({
          where: { id: uploadId },
          data: {
            status: 'COMPLETED',
            documentId: document.id,
            versionId: version.id,
            canonicalStorageVersionId: storageVersionId,
            leaseExpiresAt: null,
          },
        });
        return { documentId: document.id, versionId: version.id };
      });
    } catch (caught) {
      const error =
        typeof caught === 'object' &&
        caught !== null &&
        'name' in caught &&
        caught.name === 'PreconditionFailed'
          ? new AppError(400, 'INVALID_UPLOAD')
          : caught;
      if (
        error instanceof AppError &&
        ['INVALID_UPLOAD', 'STAGING_CHANGED'].includes(error.code)
      )
        await db.uploadIntent.updateMany({
          where: {
            id: uploadId,
            finalizeAttemptId: attempt,
            status: 'FINALIZING',
          },
          data: { status: 'FAILED', leaseExpiresAt: null },
        });
      // Keep other partial failures durable for recovery; never delete a possibly copied canonical object here.
      throw error instanceof AppError
        ? error
        : new AppError(503, 'STORAGE_UNAVAILABLE');
    }
  };
}
