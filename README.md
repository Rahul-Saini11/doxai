# DoxAI

Chat with your documents. **Phases 1 and 2 are implemented. Phase 3 has not started.** Authentication and private storage foundations are available; PDF ingestion, queues, extraction, embeddings and chat are not implemented. [PLAN.md](PLAN.md) defines the milestone boundaries.

## Local setup

Use Node.js 22.22+ (`.nvmrc` pins 22.22.0), npm 10+, and Docker with Compose.

```sh
cp .env.example .env
npm ci
docker compose up --build -d --wait
```

On an existing checkout, preserve your `.env` and append missing entries from `.env.example` instead of overwriting it. Replace the local database password consistently in `POSTGRES_PASSWORD` and `DATABASE_URL`, and replace `AUTH_SECRET` with at least 32 random characters. Use a URL-safe local database password because Compose constructs its internal database URL from `POSTGRES_PASSWORD`. Existing PostgreSQL volumes retain their original password. Never reuse production secrets.

The placeholder Cognito/S3 values let local health endpoints and the application shell boot without creating or contacting cloud resources. They do **not** provide a working hosted sign-in or S3 account. Automated coverage is deferred until after MVP deployment. A manual hosted-login/file-transfer run needs existing, explicitly authorized cloud resources; none were provisioned during implementation.

- Web: http://localhost:3000
- Web liveness: http://localhost:3000/health
- API liveness: http://localhost:4000/api/v1/health
- API readiness: http://localhost:4000/api/v1/ready
- Safe browser session: http://localhost:3000/api/auth/session
- Authenticated profile via BFF: http://localhost:3000/api/backend/auth/me

Compose exposes host ports only on loopback and uses persistent PostgreSQL/Redis volumes. Redis uses AOF and `noeviction`. The one-shot Prisma migration adopts the existing pgvector extension with `CREATE EXTENSION IF NOT EXISTS`, creates the authentication/document lifecycle schema and gates API startup. No database reset is required. The web waits for API readiness. `Dockerfile.local` and this Compose file are local development configuration, not production deployment artifacts.

For application hot reload on the host:

```sh
docker compose up -d --wait postgres redis
node --env-file=.env node_modules/prisma/build/index.js migrate deploy --config apps/api/prisma.config.ts
npm run dev
```

Stop existing Compose API/web services first if their ports are already in use. The API and web development launchers read root `.env` and pass only explicit process-specific allowlists to their child processes. Database, Redis, AWS and AI secrets are not passed to Next.js. Explicit shell/Compose values override local defaults. Adjust host URLs if you change published database/Redis ports; containers use internal service hostnames.

`npm ci` generates the API-owned Prisma client. The schema and unchanged migration history live in `apps/api/prisma`, CLI configuration in `apps/api/prisma.config.ts`, and the client wrapper/generated output in `apps/api/src/infrastructure/database`. Generated client code and build artifacts are ignored. Use `npm run db:validate` to validate the schema, `npm run db:generate` after schema changes and `npm run db:migrate` with an explicitly exported `DATABASE_URL` to deploy migrations. Prisma's generation-only fallback URL is never a live-service credential; real migration commands require the target database configuration.

## Authentication and BFF

Auth.js 5.0.0-beta.32 is pinned with Next.js 16.5.1. Its current v5 release is a beta. Automated compatibility coverage will be restored in the post-deployment testing milestone.

- Cognito Authorization Code flow uses PKCE, state and OIDC nonce validation, email verification and managed registration/recovery.
- Provider tokens remain in encrypted HttpOnly session cookies, with Secure cookies required for production HTTPS and SameSite=Lax/host-only scope. JavaScript session responses expose only profile fields, expiry and a safe refresh-error code.
- Sessions have an absolute eight-hour application limit. Refresh occurs server-side within a 60-second expiry margin. Invalid refresh credentials clear session chunks; temporary failures preserve the session but never forward expired credentials. Configure Cognito refresh tokens without rotation for this MVP; shared coordination is required before enabling rotation.
- Signout attempts refresh-token revocation, clears Auth.js session cookie chunks and follows a fixed Cognito managed logout URL. Provider failure is logged with a static message while local cookies are still cleared. Offline access JWT verification cannot immediately revoke already issued access tokens.
- The BFF accepts only explicit GET profile/document/file-grant paths, rejects arbitrary paths and query strings, strips browser Authorization/identity headers, and forwards the server-resolved access token. Bodies, responses, cookies and upstream calls are bounded. Auth/grant responses use `private, no-store` and `no-referrer`.
- Auth.js POST handlers require the configured Origin in addition to Auth.js CSRF validation. Future custom BFF mutations already have exact-origin and double-submit CSRF validation; `/api/csrf` issues that token. The public upload/chat mutations are not enabled yet.

Express independently verifies Cognito signature, issuer, expiration, client ID and access-token use with `aws-jwt-verify`. Local users are keyed by verified `sub`; first-request provisioning obtains a matching, verified email from Cognito userInfo. Client user IDs and identity headers cannot select a tenant.

The implemented protected APIs are `GET /api/v1/auth/me`, `GET /api/v1/documents`, `GET /api/v1/documents/:id`, and `GET /api/v1/documents/:id/file`. Foreign/deleted resources return 404; inactive/non-READY files return 409. File-grant requests are limited to 30 per user per minute by shared atomic Redis counters and fail closed when the limiter is unavailable.

## Existing-resource configuration (manual, not provisioning)

Configure these settings only for resources you already have permission to use:

- Next.js: `AUTH_SECRET`, `AUTH_COGNITO_ID`, `AUTH_COGNITO_SECRET`, `AUTH_COGNITO_ISSUER`, `COGNITO_DOMAIN`, `WEB_URL`, and server-only `API_URL`.
- Express: `COGNITO_USER_POOL_ID`, the matching `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `AWS_REGION`, `AWS_S3_BUCKET`, database/Redis URLs and storage limits. Do not give Express the Auth.js or Cognito client secret. Use the AWS default credential chain locally and an EC2 IAM role in production.
- Cognito: managed login with email verification/self-registration, authorization code grant, `openid email profile` scopes, a confidential web client, no refresh-token rotation, a bounded refresh lifetime (recommended one day) and short access-token lifetime (at most one hour). Register exactly `http://localhost:3000/api/auth/callback/cognito` locally and the corresponding HTTPS production callback; allow only the intended sign-out origins. Keep the web/API client IDs identical.
- S3: private bucket, blocked public access/ACLs, encryption at rest, HTTPS-only policy and least-privilege staging/canonical/deletion-journal prefixes. Allow only explicit frontend origins in S3 CORS, required POST/GET/HEAD methods, range requests and the response headers needed by the future PDF viewer. If versioning is enabled, copies/downloads pin exact object versions and deletion must remove all applicable versions.

No AWS/Cognito/S3 resource configuration was applied. Never add backend secrets to `NEXT_PUBLIC` variables or share local credentials in the repository.

## Storage foundation and Phase 3 boundary

The internal storage service persists upload intents before issuing size-constrained, encrypted S3 POST grants to random staging keys. Quota reservations serialize per user and idempotency keys prevent duplicate intents. Finalization freezes the observed ETag/source version, copies within S3 into a browser-inaccessible canonical key, then conditionally creates one PENDING version using an expiring attempt lease. Interrupted copies and stale/cancelled attempts retain durable keys for later reconciliation. Recovered attempts cannot select new staging bytes. Same-document version pointers are enforced with composite foreign keys.

Requesting a replacement grant preserves the current document; successful finalization clears the active pointer atomically. Download signing checks ownership and active READY status under a document lock, pins the object version and fixes expiry at authorization time. Upload grants last at most five minutes; downloads at most 60 seconds. Existing grants, active transfers and already downloaded bytes cannot be recalled by application revocation alone.

**No public upload initiation/completion endpoints, BullMQ jobs, reconciler or READY activation were added in Phase 2.** The storage service remains internal until upload orchestration is enabled. Actual PDF signatures/hashes/pages, ingestion and eventual cleanup/reconciliation belong to Phase 3 and later lifecycle milestones. Until those checks exist, finalized PENDING versions cannot be downloaded. CleanupTask and independent deletion-tombstone schema/adapter foundations exist; deletion workflows and backup restore guarantees remain future work.

The lifecycle lock order reserves a user quota row first when needed, then sorted conversation rows when those exist, sorted document rows and version/attempt rows. Never acquire a user/conversation lock after a document lock. The current services do not hold database locks over S3, Cognito or other external calls.

## Validation

```sh
npm run check
WEB_URL=https://localhost:3000 NEXT_TELEMETRY_DISABLED=1 npm run build
```

Production builds validate a production HTTPS auth origin; `https://localhost:3000` above is a build-time value, not a claim that the development server serves TLS. Use the real HTTPS origin when deploying. `npm run check` runs ESLint, strict TypeScript for all workspaces and Prettier. CI runs these checks, builds, dependency auditing and Compose readiness, with no automated test suite.

Automated test files, Vitest/Supertest/Vite test tooling, test scripts/configs and test-only packages were removed at the user's request. Do not add tests now; the roadmap schedules them after MVP deployment and explicit approval. Runtime health checks and manual review remain in place. Earlier test execution records in PLAN.md are historical.

The web UI uses official shadcn/ui components in `apps/web/components/ui`, configured by `components.json`, with shared Tailwind theme tokens and the `cn` utility. Add future components through the official shadcn CLI in the web workspace.

A same-major Effect override patches a Prisma CLI transitive advisory. ESLint 9 remains required by Next.js lint-plugin peers and emits an npm deprecation warning; track its compatible upgrade before production.

Stop services while retaining local data:

```sh
docker compose down
```

## Architecture and limitations

The monorepo remains independently deployable Next.js and Express, API-owned Prisma database integration, PostgreSQL/pgvector, Redis/BullMQ, private S3 and Cognito. Production remains Vercel plus a single EC2 Docker Compose backend. No alternative hosting service, RAG framework or cloud infrastructure was introduced.

Hosted registration/login/recovery, real S3 transfers/IAM/CORS, Vercel/Nginx cookie-header behavior, production deployment, capacity, certificate renewal and deletion-safe backup recovery have not been exercised against cloud infrastructure. Static/build checks and historical local observations do not establish those production guarantees. See [PLAN.md](PLAN.md), [docs/DECISIONS.md](docs/DECISIONS.md) and [docs/AI_LOG.md](docs/AI_LOG.md) for observed validation and outstanding milestones.

## Current development status

Foundation, authentication and private-storage foundations are implemented. Ingestion remains pending approval. Source configuration is capability-named, the frontend uses shadcn/ui, and automated testing is deferred until after MVP deployment. No cloud deployment or provisioning has been authorized by this update.

The current UI can also be previewed independently with `PORT=3001 WEB_URL=http://localhost:3001 npm run dev --workspace=@doxai/web`. An earlier Docker refresh encountered a BuildKit storage I/O error. The subsequent database-relocation image build and Compose startup succeeded with the existing volumes; no Docker data was pruned.

## Backend module layout

`apps/api/src/app.ts` composes middleware and routers. Auth, documents and health each keep routes and handlers in their module folders. Auth/document validation lives in separate `validation.ts` files; services own business logic. Cognito verification and S3 access live under `infrastructure`, with centralized HTTP error handling under `middleware`.

The API development launcher passes only an explicit backend environment allowlist to the server, excluding Auth.js/Cognito client secrets. Production `API_URL` requires HTTPS; exact loopback hosts permit HTTP for local development/builds. Sign-in returns to the application; only an explicit sign-out POST may redirect to the configured Cognito logout endpoint. Invalid JWTs return 401, while verification service failures return a sanitized 503 and deny access.

Database relocation validation: Prisma generation/schema validation, lint/type/format checks, both production builds, npm clean-install dry run and Compose configuration validation passed; the dependency audit reported zero vulnerabilities. The migration SQL/history is unchanged. Docker verification subsequently passed: all images built, the refreshed stack is healthy, the migration task exited successfully with no pending migrations, and the API compiled inside the container. The applied migration checksum matches the relocated SQL. Local health/home/session checks returned 200; unauthenticated API/BFF profile requests returned 401. Existing database/Redis volumes were retained, and services are left running. Hosted Cognito/S3 verification and automated tests remain outstanding.
