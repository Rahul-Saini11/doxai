-- Phase 1 infrastructure only. Application models/Prisma migrations begin in Phase 2.
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
COMMIT;
