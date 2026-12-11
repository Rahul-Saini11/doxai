# Technical decisions

## Phase 1 — Foundation

- Retain the approved Next.js/Express modular monolith, npm workspaces and independently deployable applications. Business features remain in Express; the current web page contains no business logic.
- Use strict TypeScript across application code and tests, with ESLint and Prettier at the root. ESLint 9.39.5 is required by the current Next.js React lint-plugin peer range; npm reports that major as unsupported, so track the compatible ESLint 10 upgrade before production. Keep one root lockfile and explicit application workspaces.
- Use a small `pg` connection pool only for the infrastructure readiness probe. This does not replace Prisma: application models and Prisma migrations begin in Phase 2. The existing driver can later support a Prisma PostgreSQL adapter where appropriate.
- Use ioredis for Redis connectivity so the future BullMQ integration can use the same client family. Keep offline queuing disabled for fail-fast API readiness checks; future worker connection settings must be configured separately.
- Bootstrap only the pgvector extension through an idempotent SQL task in local Compose. The API waits for migration success and dependency health. Phase 2 must baseline/adopt the extension in Prisma migration history without assuming PostgreSQL is empty.
- Keep liveness independent of dependencies; readiness checks PostgreSQL, vector extension availability and Redis. Do not contact Cognito/S3/OpenAI or require their secrets before the owning milestone.
- Pin Node 22.22.0 for local containers and CI and require Node 22.22+ for host development. Current lint/test tooling requires a newer Node than the preinstalled 22.11 host; validation uses the pinned runtime without changing the system installation. Production infrastructure/version pinning will be revisited in Phase 8.
- Do not create a nonfunctional worker or production deployment configuration during Phase 1. Local Compose intentionally grows as later milestones are approved.

## Phase 1 validation environment

- Execute the API as Node PID 1 in Compose so SIGTERM reaches its bounded HTTP drain and connection cleanup directly. Verified exit code 0 on shutdown.
- Validate migration failure gates in a disposable Compose project with separate volumes; do not corrupt the development migration to prove startup gating.
- Keep API host development on root `.env`, while Next.js receives `API_URL` explicitly. Loading root `.env` into Next.js would also grant it database and Redis secrets.
