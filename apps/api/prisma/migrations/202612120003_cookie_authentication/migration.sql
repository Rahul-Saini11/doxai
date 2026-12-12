BEGIN;
CREATE TABLE "AuthIdentityFence" (
 "key" VARCHAR(64) PRIMARY KEY, "generation" INTEGER NOT NULL DEFAULT 0, "resetPending" BOOLEAN NOT NULL DEFAULT FALSE,
 "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AuthIdentityFence_updatedAt_idx" ON "AuthIdentityFence"("updatedAt");
CREATE TABLE "AuthGrant" (
 "id" UUID PRIMARY KEY, "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "identityKey" VARCHAR(64) NOT NULL REFERENCES "AuthIdentityFence"("key") ON DELETE RESTRICT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3),
 CONSTRAINT "AuthGrant_lifetime_check" CHECK ("expiresAt">"createdAt")
);
CREATE INDEX "AuthGrant_userId_expiresAt_idx" ON "AuthGrant"("userId","expiresAt");
CREATE INDEX "AuthGrant_expiresAt_idx" ON "AuthGrant"("expiresAt");
CREATE INDEX "AuthGrant_identityKey_idx" ON "AuthGrant"("identityKey");
CREATE TABLE "RateLimitBucket" (
 "key" VARCHAR(64) NOT NULL, "windowStart" TIMESTAMP(3) NOT NULL,
 "expiresAt" TIMESTAMP(3) NOT NULL, "count" INTEGER NOT NULL DEFAULT 1 CHECK ("count">0),
 PRIMARY KEY("key","windowStart")
);
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");
COMMIT;
