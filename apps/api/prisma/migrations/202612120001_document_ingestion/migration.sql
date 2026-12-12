BEGIN;
ALTER TABLE "DocumentVersion" ADD COLUMN "ingestionRuns" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_ingestionRuns_check" CHECK ("ingestionRuns" >= 0);
ALTER TABLE "UploadIntent" ADD COLUMN "cleanupErrorCode" TEXT;
ALTER TABLE "UploadIntent" ADD COLUMN "nextCleanupAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "UploadIntent_cleanup_due_idx" ON "UploadIntent" ("cleanupAfter", "nextCleanupAt");

CREATE TABLE "DocumentChunk" (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  "versionId" UUID NOT NULL,
  "chunkIndex" INTEGER NOT NULL CHECK ("chunkIndex" >= 0),
  "pageNumber" INTEGER NOT NULL CHECK ("pageNumber" BETWEEN 1 AND 300),
  content TEXT NOT NULL,
  "tokenCount" INTEGER NOT NULL CHECK ("tokenCount" BETWEEN 1 AND 1000),
  embedding vector(1536) NOT NULL,
  "searchVector" tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, content)) STORED,
  metadata JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY (id),
  CONSTRAINT "DocumentChunk_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "DocumentVersion" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DocumentChunk_versionId_chunkIndex_key" ON "DocumentChunk" ("versionId", "chunkIndex");
CREATE INDEX "DocumentChunk_searchVector_idx" ON "DocumentChunk" USING GIN ("searchVector");

CREATE TABLE "IngestionChunk" (
  "versionId" UUID NOT NULL,
  "attemptId" UUID NOT NULL,
  "chunkIndex" INTEGER NOT NULL CHECK ("chunkIndex" >= 0),
  "pageNumber" INTEGER NOT NULL CHECK ("pageNumber" BETWEEN 1 AND 300),
  content TEXT NOT NULL,
  "tokenCount" INTEGER NOT NULL CHECK ("tokenCount" BETWEEN 1 AND 1000),
  embedding vector(1536) NOT NULL,
  metadata JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IngestionChunk_pkey" PRIMARY KEY ("versionId", "attemptId", "chunkIndex"),
  CONSTRAINT "IngestionChunk_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "DocumentVersion" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "IngestionChunk_createdAt_idx" ON "IngestionChunk" ("createdAt");

CREATE TABLE "WorkerLease" (
  id TEXT NOT NULL,
  owner TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkerLease_pkey" PRIMARY KEY (id)
);
CREATE TABLE "IngestionBudget" (
  "userId" UUID NOT NULL,
  day DATE NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0),
  CONSTRAINT "IngestionBudget_pkey" PRIMARY KEY ("userId", day),
  CONSTRAINT "IngestionBudget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
COMMIT;
