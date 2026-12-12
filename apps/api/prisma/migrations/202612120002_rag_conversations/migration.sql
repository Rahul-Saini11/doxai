BEGIN;
CREATE TYPE "MessageRole" AS ENUM ('USER','ASSISTANT');
CREATE TYPE "MessageStatus" AS ENUM ('PENDING','ANSWERED','INSUFFICIENT_EVIDENCE','OUTDATED','FAILED');
CREATE TABLE "Conversation" (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  "nextTurn" INTEGER NOT NULL DEFAULT 0 CHECK ("nextTurn">=0),
  "turnAttemptId" UUID,
  "turnLeaseExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Conversation_pkey" PRIMARY KEY (id),
  CONSTRAINT "Conversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Conversation_turnLease_check" CHECK (("turnAttemptId" IS NULL)=("turnLeaseExpiresAt" IS NULL))
);
CREATE INDEX "Conversation_userId_updatedAt_idx" ON "Conversation" ("userId","updatedAt");
CREATE INDEX "Conversation_turnLeaseExpiresAt_idx" ON "Conversation" ("turnLeaseExpiresAt");
CREATE TABLE "Message" (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  "conversationId" UUID NOT NULL,
  role "MessageRole" NOT NULL,
  content TEXT NOT NULL CHECK (char_length(content)<=8000),
  status "MessageStatus" NOT NULL DEFAULT 'PENDING',
  "requestId" UUID,
  "requestHash" TEXT,
  "turnNumber" INTEGER NOT NULL CHECK ("turnNumber">0),
  position INTEGER NOT NULL CHECK (position IN (0,1)),
  "userMessageId" UUID,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Message_pkey" PRIMARY KEY (id),
  CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Message_userMessageId_fkey" FOREIGN KEY ("userMessageId") REFERENCES "Message" (id) ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT "Message_role_position_check" CHECK ((role='USER' AND position=0 AND "requestId" IS NULL AND "userMessageId" IS NULL) OR (role='ASSISTANT' AND position=1 AND "requestId" IS NOT NULL AND "requestHash" IS NOT NULL))
);
CREATE UNIQUE INDEX "Message_userMessageId_key" ON "Message" ("userMessageId");
CREATE UNIQUE INDEX "Message_conversationId_requestId_key" ON "Message" ("conversationId","requestId");
CREATE UNIQUE INDEX "Message_conversationId_turnNumber_position_key" ON "Message" ("conversationId","turnNumber",position);
CREATE INDEX "Message_conversationId_status_idx" ON "Message" ("conversationId",status);
CREATE TABLE "Citation" (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  "messageId" UUID NOT NULL,
  "chunkId" UUID,
  "citationIndex" INTEGER NOT NULL CHECK ("citationIndex" BETWEEN 1 AND 8),
  "versionId" UUID NOT NULL,
  "documentName" TEXT NOT NULL,
  "versionNumber" INTEGER NOT NULL CHECK ("versionNumber">0),
  "pageNumber" INTEGER NOT NULL CHECK ("pageNumber">0),
  quote TEXT NOT NULL CHECK (char_length(quote) BETWEEN 1 AND 600),
  "sourceAvailable" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "Citation_pkey" PRIMARY KEY (id),
  CONSTRAINT "Citation_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Citation_chunkId_fkey" FOREIGN KEY ("chunkId") REFERENCES "DocumentChunk" (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Citation_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "DocumentVersion" (id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Citation_messageId_citationIndex_key" ON "Citation" ("messageId","citationIndex");
CREATE INDEX "Citation_versionId_idx" ON "Citation" ("versionId");
CREATE INDEX "Citation_chunkId_idx" ON "Citation" ("chunkId");
CREATE TABLE "MessageSource" (
  "messageId" UUID NOT NULL,
  "versionId" UUID NOT NULL,
  CONSTRAINT "MessageSource_pkey" PRIMARY KEY ("messageId","versionId"),
  CONSTRAINT "MessageSource_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MessageSource_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "DocumentVersion" (id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MessageSource_versionId_messageId_idx" ON "MessageSource" ("versionId","messageId");
CREATE TABLE "ChatBudget" (
  "userId" UUID NOT NULL,
  day DATE NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens>=0),
  CONSTRAINT "ChatBudget_pkey" PRIMARY KEY ("userId",day),
  CONSTRAINT "ChatBudget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" (id) ON DELETE CASCADE ON UPDATE CASCADE
);
COMMIT;
