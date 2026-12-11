BEGIN;
-- Adopt an existing vector extension without resetting the database.
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "VersionStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('ISSUED', 'FINALIZING', 'COMPLETED', 'EXPIRED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "cognitoSub" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "activeVersionId" UUID,
    "latestVersionId" UUID,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageVersionId" TEXT,
    "ingestionAttemptId" UUID,
    "processingLeaseExpiresAt" TIMESTAMP(3),
    "fileHash" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "pageCount" INTEGER,
    "status" "VersionStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadIntent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "documentId" UUID,
    "versionId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "documentName" TEXT NOT NULL,
    "stagingKey" TEXT NOT NULL,
    "canonicalKey" TEXT NOT NULL,
    "expectedSize" INTEGER NOT NULL,
    "expectedContentType" TEXT NOT NULL,
    "expectedSha256" TEXT NOT NULL,
    "sourceETag" TEXT,
    "sourceStorageVersionId" TEXT,
    "canonicalStorageVersionId" TEXT,
    "status" "UploadStatus" NOT NULL DEFAULT 'ISSUED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "cleanupAfter" TIMESTAMP(3) NOT NULL,
    "finalizeAttemptId" UUID,
    "leaseExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UploadIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CleanupTask" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "storageKeys" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "CleanupTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeletionTombstone" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL,
    "cleanupTaskId" UUID NOT NULL,
    "exportedAt" TIMESTAMP(3),

    CONSTRAINT "DeletionTombstone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_cognitoSub_key" ON "User"("cognitoSub");

-- CreateIndex
CREATE INDEX "Document_userId_deletedAt_idx" ON "Document"("userId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_id_userId_key" ON "Document"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_storageKey_key" ON "DocumentVersion"("storageKey");

-- CreateIndex
CREATE INDEX "DocumentVersion_status_processingLeaseExpiresAt_idx" ON "DocumentVersion"("status", "processingLeaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_documentId_versionNumber_key" ON "DocumentVersion"("documentId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_id_documentId_key" ON "DocumentVersion"("id", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_versionId_key" ON "UploadIntent"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_stagingKey_key" ON "UploadIntent"("stagingKey");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_canonicalKey_key" ON "UploadIntent"("canonicalKey");

-- CreateIndex
CREATE INDEX "UploadIntent_status_expiresAt_idx" ON "UploadIntent"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "UploadIntent_documentId_idx" ON "UploadIntent"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_userId_idempotencyKey_key" ON "UploadIntent"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CleanupTask_status_nextAttemptAt_idx" ON "CleanupTask"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "CleanupTask_documentId_idx" ON "CleanupTask"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DeletionTombstone_documentId_key" ON "DeletionTombstone"("documentId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_activeVersionId_id_fkey" FOREIGN KEY ("activeVersionId", "id") REFERENCES "DocumentVersion"("id", "documentId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_latestVersionId_id_fkey" FOREIGN KEY ("latestVersionId", "id") REFERENCES "DocumentVersion"("id", "documentId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "Document"("id", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_valid_metadata" CHECK ("versionNumber" > 0 AND "fileSize" > 0 AND "fileSize" <= 25000000 AND "fileHash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_valid_metadata" CHECK ("expectedSize" > 0 AND "expectedSize" <= 25000000 AND "expectedContentType" = 'application/pdf' AND "expectedSha256" ~ '^[a-f0-9]{64}$');
COMMIT;
