# DoxAI

Chat with your documents. This repository currently implements **Phase 1 — Foundation** only. Authentication, uploads, RAG and application data models are not implemented. See [PLAN.md](PLAN.md) for requirements and milestone approval gates.

## Local setup

Prerequisites: Node.js 22.22+ (`.nvmrc` pins 22.22.0), npm 10+, and Docker with Compose. No AWS resources or external AI account are needed for Phase 1.

```sh
cp .env.example .env
npm ci
```

Replace `POSTGRES_PASSWORD` and the matching URL password in your ignored `.env` with a local development value. Use a URL-safe local password because Compose constructs its internal connection URL from `POSTGRES_PASSWORD`; never reuse production credentials. Existing PostgreSQL volumes retain the password used at initial creation.

Run all current services:

```sh
docker compose up --build -d --wait
```

- Web: http://localhost:3000
- Web liveness: http://localhost:3000/health
- API liveness: http://localhost:4000/api/v1/health
- API readiness: http://localhost:4000/api/v1/ready

Only loopback host ports are published. PostgreSQL and Redis use named persistent volumes. Redis uses AOF and `noeviction`. This Compose file and `Dockerfile.local` are for local development, not production. Rebuild after source changes; no host source tree or host dependencies are mounted into the containers.

The one-shot `migrate` service enables pgvector transactionally and exits successfully before API startup. The API also waits for healthy Redis; the web waits for API readiness. Application schema and Prisma migration history begin in Phase 2. No placeholder worker is started before queue work exists.

For host development with application hot reload, start only infrastructure and its migration:

```sh
docker compose up -d --wait postgres redis
docker compose run --rm migrate
API_URL=http://localhost:4000 npm run dev
```

The API development command reads root `.env` using Node's native env-file support. The web command deliberately does not load the root file, keeping database/Redis secrets out of Next.js; pass its server-only `API_URL` explicitly as shown above. Explicit shell/Compose environment values take precedence.

If using nondefault database/Redis host ports, update the corresponding host URLs in `.env`. Compose applications use internal service hostnames and default container ports regardless of host mappings. Compose overrides process variables explicitly and does not inject the entire root `.env` into Next.js.

## Validation

```sh
npm run check
API_URL=http://localhost:4000 NEXT_TELEMETRY_DISABLED=1 npm run build
node --env-file=.env node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts
```

`check` runs ESLint, strict TypeScript checks, unit/HTTP tests and formatting. Integration tests are a separate required check against real PostgreSQL/pgvector and Redis; they intentionally fail rather than silently skip when configuration or services are unavailable. `npm run test:integration` is available when the service URLs are already exported in the shell. CI runs checks, builds and the real-service integration suite using isolated Compose volumes.

Readiness returns 503 when PostgreSQL/pgvector or Redis is unavailable; liveness remains independent. Responses contain dependency states only, never connection strings or raw errors. The API drains HTTP work and closes connections on SIGTERM/SIGINT with a bounded deadline.

Stop services without removing persistent data:

```sh
docker compose down
```

Removing named volumes destroys local data; it is not part of ordinary startup or shutdown.

## Architecture and boundaries

- `apps/web`: independently deployable Next.js App Router application with Tailwind CSS. The eventual Auth.js BFF forwards only JSON controls; it will not contain core business logic.
- `apps/api`: independently deployable Express application. Configuration, infrastructure and health service are separated; controllers remain thin.
- `packages/database/sql`: minimal local infrastructure migration. Prisma models and application migrations are reserved for Phase 2.
- A single root npm lockfile and strict shared TypeScript settings govern the monorepo.

Production remains Vercel for Next.js and one EC2 instance running separate API, worker, PostgreSQL, Redis and Nginx containers. Auth.js/Cognito, private S3 direct transfers and OpenAI are later milestones. Production Compose, provisioning and deployment are not implemented or authorized by Phase 1.

## Limitations

This is an unauthenticated foundation with public health endpoints and no document APIs. Readiness checks dependency connectivity and the vector extension, not future application schemas or AI-provider availability. Docker local development uses a database owner role; least-privilege production roles, backups, TLS and cloud configuration belong to later milestones. Never expose the local Compose services publicly. See [docs/DECISIONS.md](docs/DECISIONS.md) and [docs/AI_LOG.md](docs/AI_LOG.md).

## Phase 1 validation record

Validated locally on 11 December 2026 with Node 22.22.0: lint, strict type checks, 25 unit/HTTP tests, formatting, both builds, 2 real-service integration tests and the complete local Compose startup passed. Manual runtime checks verified Redis/PostgreSQL outage recovery without API restart, SIGTERM exit 0, loopback port bindings and migration-failure startup blocking in a separate disposable Compose project. GitHub-hosted CI has not been executed.

The installed system Node 22.11 was left unchanged; checks used an isolated Node 22.22.0 runtime. Docker validation used an isolated anonymous client config because the user's default credential helper stalled. No user Docker configuration was changed. ESLint 9 is currently required by Next.js React lint-plugin peers and emits an npm deprecation warning; track a compatible ESLint 10 upgrade before production.
