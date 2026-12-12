# DoxAI

Chat with your documents. **Foundation, authentication/storage, ingestion and RAG/conversation APIs are available locally.** The document/chat frontend has not started. Hosted upload-to-embedding acceptance still requires configured Cognito, S3 and OpenAI resources. [PLAN.md](PLAN.md) defines the milestone boundaries.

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

Stop existing Compose API/web/worker services first if their ports are already in use. The API and web development launchers read root `.env` and pass only explicit process-specific allowlists to their child processes. Database, Redis, AWS and AI secrets are not passed to Next.js. Explicit shell/Compose values override local defaults. Adjust host URLs if you change published database/Redis ports; containers use internal service hostnames.

`npm ci` generates the API-owned Prisma client. The schema and unchanged migration history live in `apps/api/prisma`, CLI configuration in `apps/api/prisma.config.ts`, and the client wrapper/generated output in `apps/api/src/infrastructure/database`. Generated client code and build artifacts are ignored. Use `npm run db:validate` to validate the schema, `npm run db:generate` after schema changes and `npm run db:migrate` with an explicitly exported `DATABASE_URL` to deploy migrations. Prisma's generation-only fallback URL is never a live-service credential; real migration commands require the target database configuration.

## Authentication and BFF

Auth.js 5.0.0-beta.32 is pinned with Next.js 16.5.1. Its current v5 release is a beta. Automated compatibility coverage will be restored in the post-deployment testing milestone.

- Cognito Authorization Code flow uses PKCE, state and OIDC nonce validation, email verification and managed registration/recovery.
- Provider tokens remain in encrypted HttpOnly session cookies, with Secure cookies required for production HTTPS and SameSite=Lax/host-only scope. JavaScript session responses expose only profile fields, expiry and a safe refresh-error code.
- Sessions have an absolute eight-hour application limit. Refresh occurs server-side within a 60-second expiry margin. Invalid refresh credentials clear session chunks; temporary failures preserve the session but never forward expired credentials. Configure Cognito refresh tokens without rotation for this MVP; shared coordination is required before enabling rotation.
- Signout attempts refresh-token revocation, clears Auth.js session cookie chunks and follows a fixed Cognito managed logout URL. Provider failure is logged with a static message while local cookies are still cleared. Offline access JWT verification cannot immediately revoke already issued access tokens.
- The BFF accepts explicit GET profile/document/file/status paths and metadata-only POST upload/completion/retry paths, rejects arbitrary paths and query strings, strips browser Authorization/identity headers, and forwards the server-resolved access token. Bodies, responses, cookies and upstream calls are bounded. Auth/grant responses use `private, no-store` and `no-referrer`.
- Auth.js POST handlers require the configured Origin in addition to Auth.js CSRF validation. Future custom BFF mutations already have exact-origin and double-submit CSRF validation; `/api/csrf` issues that token. The public upload/chat mutations are not enabled yet.

Express independently verifies Cognito signature, issuer, expiration, client ID and access-token use with `aws-jwt-verify`. Local users are keyed by verified `sub`; first-request provisioning obtains a matching, verified email from Cognito userInfo. Client user IDs and identity headers cannot select a tenant.

Protected APIs include `GET /api/v1/auth/me`, owned document metadata/file/status/version reads, metadata-only upload reservation/completion and ingestion retry. Foreign/deleted resources return 404; inactive/non-READY files return 409. File-grant requests are limited to 30 per user per minute by shared atomic Redis counters and fail closed when the limiter is unavailable.

## Existing-resource configuration (manual, not provisioning)

Configure these settings only for resources you already have permission to use:

- Next.js: `AUTH_SECRET`, `AUTH_COGNITO_ID`, `AUTH_COGNITO_SECRET`, `AUTH_COGNITO_ISSUER`, `COGNITO_DOMAIN`, `WEB_URL`, and server-only `API_URL`.
- Express: `OPENAI_API_KEY`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_CHAT_MODEL`, chat limits, `COGNITO_USER_POOL_ID`, the matching `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `AWS_REGION`, `AWS_S3_BUCKET`, database/Redis URLs and storage limits. Do not give Express the Auth.js or Cognito client secret. Use the AWS default credential chain locally and an EC2 IAM role in production.
- Cognito: managed login with email verification/self-registration, authorization code grant, `openid email profile` scopes, a confidential web client, no refresh-token rotation, a bounded refresh lifetime (recommended one day) and short access-token lifetime (at most one hour). Register exactly `http://localhost:3000/api/auth/callback/cognito` locally and the corresponding HTTPS production callback; allow only the intended sign-out origins. Keep the web/API client IDs identical.
- S3: private bucket, blocked public access/ACLs, encryption at rest, HTTPS-only policy and least-privilege staging/canonical/deletion-journal prefixes. Allow only explicit frontend origins in S3 CORS, required POST/GET/HEAD methods, range requests and the response headers needed by the future PDF viewer. If versioning is enabled, copies/downloads pin exact object versions and deletion must remove all applicable versions.

No AWS/Cognito/S3 resource configuration was applied. Never add backend secrets to `NEXT_PUBLIC` variables or share local credentials in the repository.

## Storage and document ingestion

The internal storage service persists upload intents before issuing size-constrained, encrypted S3 POST grants to random staging keys. Quota reservations serialize per user and idempotency keys prevent duplicate intents. Finalization freezes the observed ETag/source version, copies within S3 into a browser-inaccessible canonical key, then conditionally creates one PENDING version using an expiring attempt lease. Interrupted copies and stale/cancelled attempts retain durable keys for later reconciliation. Recovered attempts cannot select new staging bytes. Same-document version pointers are enforced with composite foreign keys.

Requesting a replacement grant preserves the current document; successful finalization clears the active pointer atomically. Download signing checks ownership and active READY status under a document lock, pins the object version and fixes expiry at authorization time. Upload grants last at most five minutes; downloads at most 60 seconds. Existing grants, active transfers and already downloaded bytes cannot be recalled by application revocation alone.

Upload initiation/completion and status/retry APIs are enabled. A separate BullMQ worker downloads only frozen canonical bytes, validates size, SHA-256 and PDF signature, extracts text in a terminable child process, chunks by tokens and batches embeddings. Attempt-scoped staging, document/version locks, expiring database leases and fencing protect atomic chunk/READY/active-version publication. Retrieval and answer generation are implemented in Express; the full chat UI remains a later milestone.

A database-leased reconciler requeues pending work after Redis/enqueue loss, recovers expired attempts/finalizers, cleans abandoned staging and canonical copies and removes stale chunk staging. Terminal upload inventory is retained and rechecked every five minutes after grant expiry plus a five-minute transfer grace, including all S3 object versions. Cleanup failures retain a sanitized code and are retried. Existing completed canonical versions are preserved; cleanup can prune orphan versions while retaining the exact published version. Full document deletion, conversation invalidation and backup recovery remain later milestones.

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

Foundation, authentication, private storage and ingestion are implemented with local validation; real-provider ingestion acceptance remains pending configuration. RAG, conversations and citation metadata APIs are implemented; the full frontend remains pending. Source configuration is capability-named, the frontend uses shadcn/ui, and automated testing is deferred until after MVP deployment. No cloud deployment or provisioning has been authorized by this update.

The current UI can also be previewed independently with `PORT=3001 WEB_URL=http://localhost:3001 npm run dev --workspace=@doxai/web`. An earlier Docker refresh encountered a BuildKit storage I/O error. The subsequent database-relocation image build and Compose startup succeeded with the existing volumes; no Docker data was pruned.

## Backend module layout

`apps/api/src/app.ts` composes middleware and routers. Auth, documents and health each keep routes and handlers in their module folders. Auth/document validation lives in separate `validation.ts` files; services own business logic. Cognito verification and S3 access live under `infrastructure`, with centralized HTTP error handling under `middleware`.

The API development launcher passes only an explicit backend environment allowlist to the server, excluding Auth.js/Cognito client secrets. Production `API_URL` requires HTTPS; exact loopback hosts permit HTTP for local development/builds. Sign-in returns to the application; only an explicit sign-out POST may redirect to the configured Cognito logout endpoint. Invalid JWTs return 401, while verification service failures return a sanitized 503 and deny access.

Database relocation validation: Prisma generation/schema validation, lint/type/format checks, both production builds, npm clean-install dry run and Compose configuration validation passed; the dependency audit reported zero vulnerabilities. The migration SQL/history is unchanged. Docker verification subsequently passed: all images built, the refreshed stack is healthy, the migration task exited successfully with no pending migrations, and the API compiled inside the container. The applied migration checksum matches the relocated SQL. Local health/home/session checks returned 200; unauthenticated API/BFF profile requests returned 401. Existing database/Redis volumes were retained, and services are left running. Hosted Cognito/S3 verification and automated tests remain outstanding.

## Ingestion API and direct uploads

Browser callers can use `uploadDocument(file, options)` from `apps/web/lib/documents/upload.ts`. It computes SHA-256, obtains CSRF protection, requests a grant, sends PDF bytes directly to S3 with credentials omitted, then completes the upload through bounded BFF JSON. The full document-management UI belongs to the frontend milestone.

- `POST /api/v1/documents`: `{name, size, contentType: "application/pdf", sha256, idempotencyKey}`; returns a staging POST grant and upload ID.
- `POST /api/v1/documents/:id/versions`: the same metadata for an owned document. The old active version stays available until completion; completion revokes its active pointer.
- `POST /api/v1/uploads/:uploadId/complete`: `{}`; returns 202 with document/version IDs. A committed PENDING version remains durable if Redis is unavailable.
- `GET /api/v1/uploads/:uploadId`, `GET /api/v1/documents/:id/status`, and `GET /api/v1/documents/:id/versions`: owned status metadata without storage keys.
- `POST /api/v1/documents/:id/retry`: `{}`; retries the latest failed version without creating a new version. Database attempts and retained BullMQ jobs are reset/reused safely.

Browser requests use matching `/api/backend/...` paths and the CSRF token from `/api/csrf`. Express independently verifies the forwarded Cognito access token and ownership. Neither client user IDs nor arbitrary bucket/object keys are accepted. JSON bodies are limited to 16 KiB; PDFs never cross Next.js or Express upload endpoints.

## Worker configuration and limits

`npm run dev` starts API, web and worker on the host. `npm run worker:dev -w @doxai/api` starts only the worker; `npm run worker:start -w @doxai/api` uses compiled output after a build. Run migrations first. Compose runs the worker independently with the same backend source/image, migration/dependency gates, health checks, restart policy, a 768 MiB memory cap, one CPU and bounded temporary storage. Default concurrency is one; increase only after capacity measurements. Do not run duplicate host/container workers unintentionally.

Worker configuration and placeholders are documented in `.env.example`; preserve an existing `.env`. Express and the worker receive their required OpenAI settings; Next.js never receives the OpenAI key. The API receives verifier/database/Redis/S3 settings; Next.js receives only web/auth settings. Placeholder provider settings allow local health/startup, but cannot complete real uploads or embeddings. Use explicitly authorized existing resources and an EC2 IAM role in production; this milestone provisions nothing.

Defaults: 25 MB, 300 pages, two million extracted characters, 100,000 source tokens and 500 chunks per document; chunks target 600 tokens with 100-token overlap and 32 embeddings per batch. Vectors use `text-embedding-3-small` at 1536 dimensions. Admission is bounded to 100 global and five per-user outstanding ingestions, with ten upload/completion/retry actions per minute. Reserve up to 200,000 embedding input tokens per user per UTC day before calling OpenAI; failed calls keep their reservation. The SDK does not perform hidden retries; the worker allows three database-counted processing attempts. Automatic retries and manual retries do not bypass daily budgets.

PDF extraction and tokenization/chunking share a terminable child process with a 30-second deadline and 256 MiB JavaScript heap; an ingestion attempt has a five-minute deadline and a renewable 60-second lease. Parsing uses no temporary PDF files and receives no provider/database credentials. Password-protected, invalid, wholly scanned/empty, over-limit and unsupported rotated text fail with sanitized codes. Table support is a coordinate heuristic for a header plus at least two consistently aligned rows; arbitrary tables, multicolumn layouts and mixed image/text documents require further evaluation. No OCR or PDF scripting/rendering is performed. Do not interpret extracted text coverage as proof that every visual element was understood.

Local validation includes inspected two-page paragraph/table extraction and page-preserving chunks, the additive migration, vector/full-text column/index metadata, worker readiness and unauthenticated/CSRF HTTP boundaries. Real Cognito-to-S3-to-OpenAI ingestion, cloud IAM/CORS and concurrency/failure/load coverage remain unverified. Automated suites, mocks and test fixtures remain deferred until the approved post-deployment milestone.

Ingestion review fixes: chunk overlap must be smaller than `CHUNK_SIZE - 8`, the effective Unicode-safe window. Adjacent PDF text fragments use their horizontal gap and explicit whitespace, preserving words/numbers across font changes. CSRF issuance reuses a valid cookie; concurrent browser issuance is coalesced, and mutations reacquire the token with one retry only for pre-mutation CSRF rejection. Worker dependency/health renewal runs independently from cleanup reconciliation, so slow storage cleanup does not expire the worker's health record.

## Conversations, retrieval and citations

The API now supports `POST /api/v1/conversations` with `{title?}`, `GET /api/v1/conversations`, `GET /api/v1/conversations/:id/messages?before=<messageId>`, `POST /api/v1/conversations/:id/messages` with `{requestId, question, documentIds?}`, `DELETE /api/v1/conversations/:id` with `{}`, and `GET /api/v1/citations/:id`. Browser requests use the same allowlisted `/api/backend/...` paths and CSRF protection. Selected document IDs are optional, unique, owned and limited to five; omission searches the owned READY corpus (at most 50 documents). Unavailable/foreign resources fail closed. No document/chat UI was added.

Conversation creation is bounded to 50 per user and 100 turns per conversation by default. One generation lease per conversation and one active chat per user prevent overlapping turns; global concurrency defaults to four. Capacity leases are independent of conversation rows, so deleting a conversation cannot bypass the limit while its provider call is still in flight. `requestId` is unique per conversation and its question/selection fingerprint must match on replay. Completed requests return the stored result, pending requests return 409, and failed replays do not call the provider again; submit a new request ID to retry a failed turn. Expired PENDING turns are excluded from history and are marked failed when the next turn is admitted. Pending user/assistant rows are not authoritative answers; both publish their terminal state atomically with answer/citation/source validation. Message pagination uses stable turn/position order, a ten-message maximum and a 96 KiB payload cap.

Semantic retrieval uses parameterized, exact pgvector cosine search and keyword retrieval uses PostgreSQL full-text search. Both scope ownership, non-deleted documents, active READY versions and the selected version snapshot before ranking/limiting. Each returns at most 20 candidates by default. Reciprocal Rank Fusion deduplicates candidates and selects at most eight within the prompt byte budget. Recent user questions expand follow-up retrieval; bounded recent answers resolve references but are explicitly non-authoritative. Inactive, superseded or deleted history dependencies are excluded, and explicit document selection also limits eligible history.

Generation uses configurable `OPENAI_CHAT_MODEL` (default `gpt-4.1-mini`) with strict JSON output, no tools, no streaming and no SDK retries. Source text, names and history are untrusted data. Validated answers require supplied source IDs, matching inline/citation-array markers, supporting quotes present under NFKC/whitespace normalization and citations for each sentence. Invalid output gets one corrective attempt, then a fixed insufficient-evidence response. Provider failures produce sanitized errors rather than fabricated answers. Citation structure/quote checks cannot prove semantic entailment; actual answer correctness, prompt-injection robustness and retrieval recall still need evaluation.

The final transaction locks the user, conversation, sorted documents and versions; rechecks the generation attempt/lease, current ownership, deletion and active READY state; revalidates exact chunks/quotes; and commits both messages, all citations and direct/inherited MessageSource dependencies together. All supplied sources are tracked, including uncited chunks and historical dependencies. Existing replacement finalization now locks affected conversations before the document, marks dependent turns OUTDATED and revokes citation availability in that same transaction. Replaced chunk cleanup can null citation chunk IDs without losing historical snapshots/version dependencies. Conversation reads hide all conversations dependent on deleted sources, and deleting a conversation cannot let an in-flight generation recreate it. Full physical document deletion and backup cleanup still belong to their later milestone.

Chat defaults are in `.env.example`: ten requests/minute, a 45-second request deadline, ten seconds per provider call, at most 1,200 output tokens, 4,000 question bytes, 6,000 retrieval-query bytes, 16,000 context bytes, 6,000 history bytes and 30,000 total prompt-text bytes. UTF-8 byte budgets conservatively bound input tokens without reintroducing expensive synchronous tokenization on the API event loop. Each admitted provider-backed turn reserves the worst case for query embedding, two prompt/output calls and protocol/schema overhead against a one-million-token per-user UTC-day budget. Reservations, including failed/unused allowances, remain charged until the next day; this deliberately favors bounded cost over maximizing requests. Provider placeholders allow startup and safe no-document abstention, but READY-document requests require a real configured key.

BFF chat requests have a 55-second upstream deadline and a 60-second route duration setting; other control requests retain their shorter timeout. Client disconnects propagate cancellation to bounded provider calls. No provider key/token appears in browser responses, URLs or logs. Citation APIs return owned metadata and current availability, not PDF bytes or fresh download grants; source-viewer integration remains in the frontend milestone.

Current validation includes static/type/format/production builds, Prisma generation/validation, the additive local conversation migration, compiled Docker worker health, read-only scoped SQL execution, manual citation/quote/marker rejection examples and unauthenticated/CSRF HTTP checks. Real hosted Cognito/S3/OpenAI grounded-answer acceptance and automated negative-authorization, race, prompt-injection, load and recovery coverage remain unverified. No cloud resources were provisioned and no test suites, mocks or test fixtures were added.
