-- Idempotent pgvector bootstrap for local PostgreSQL.
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
COMMIT;
