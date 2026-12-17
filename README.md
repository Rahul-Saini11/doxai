# DoxAI

Chat with your documents. **The frontend workspace, authentication/storage, document ingestion and RAG/conversation APIs are implemented locally.** The browser upload-to-answer acceptance run still requires configured providers. Hosted upload-to-embedding acceptance still requires configured Cognito, S3 and OpenAI resources. [PLAN.md](PLAN.md) defines the milestone boundaries.

## Local setup

Use Node.js 22.22+ (`.nvmrc` pins 22.22.0), npm 10+, and Docker with Compose.

```sh
cp .env.example .env
# Set POSTGRES_PASSWORD and the matching DATABASE_URL password.
# Generate two different keys with openssl rand -base64 32, then set:
# AUTH_COOKIE_SECRET=<first key>
# AUTH_CSRF_SECRET=<second key>
npm ci
docker compose up --build -d --wait
```

On an existing checkout, preserve your `.env` and append missing entries from `.env.example` instead of overwriting it. Replace the local database password consistently in `POSTGRES_PASSWORD` and `DATABASE_URL`, and generate independent 32-byte base64 `AUTH_COOKIE_SECRET`/`AUTH_CSRF_SECRET` keys with `openssl rand -base64 32`. Use a URL-safe local database password because Compose constructs its internal database URL from `POSTGRES_PASSWORD`. Existing PostgreSQL volumes retain their original password. Never reuse production secrets.

The placeholder Cognito/S3 values let local health endpoints and the application shell boot without creating or contacting cloud resources. They do **not** provide a working hosted sign-in or S3 account. Automated coverage is deferred until after MVP deployment. A manual hosted-login/file-transfer run needs existing, explicitly authorized cloud resources; none were provisioned during implementation.

- Web: http://localhost:3000
- Web liveness: http://localhost:3000/health
- API liveness: http://localhost:4000/api/v1/health
- API readiness: http://localhost:4000/api/v1/ready
- Custom sign-in/register/recovery UI: http://localhost:3000/auth
- Browser profile API through Next.js: http://localhost:3000/api/v1/auth/me
- Browser CSRF bootstrap: GET http://localhost:3000/api/v1/auth/csrf with same-origin Fetch Metadata (or an explicit trusted Origin for manual calls)

Compose exposes host ports only on loopback and uses persistent PostgreSQL/Redis volumes. Redis uses AOF and `noeviction`. The one-shot Prisma migration adopts the existing pgvector extension with `CREATE EXTENSION IF NOT EXISTS`, creates the authentication/document lifecycle schema and gates API startup. No database reset is required. The web waits for API readiness. `Dockerfile.local` and this Compose file are local development configuration, not production deployment artifacts.

For application hot reload on the host:

```sh
docker compose up -d --wait postgres redis
node --env-file=.env node_modules/prisma/build/index.js migrate deploy --config apps/api/prisma.config.ts
npm run dev
```

Stop existing Compose API/web/worker services first if their ports are already in use. The API and web development launchers read root `.env` and pass only explicit process-specific allowlists to their child processes. Database, Redis, AWS and AI secrets are not passed to Next.js. Explicit shell/Compose values override local defaults. Adjust host URLs if you change published database/Redis ports; containers use internal service hostnames.

`npm ci` generates the API-owned Prisma client. The schema and unchanged migration history live in `apps/api/prisma`, CLI configuration in `apps/api/prisma.config.ts`, and the client wrapper/generated output in `apps/api/src/infrastructure/database`. Generated client code and build artifacts are ignored. Use `npm run db:validate` to validate the schema, `npm run db:generate` after schema changes and `npm run db:migrate` with an explicitly exported `DATABASE_URL` to deploy migrations. Prisma's generation-only fallback URL is never a live-service credential; real migration commands require the target database configuration.

## Authentication and cookies

Auth.js and the Next.js authentication/BFF routes have been removed. Express uses AWS SDK v3 `@aws-sdk/client-cognito-identity-provider` for Cognito registration, verification/resend, password login, refresh, revocation and password recovery. The browser sends bounded JSON through relative `/api/v1` paths with `credentials: 'include'`. Next.js/Vercel transparently rewrites that prefix to the server-only HTTPS `API_UPSTREAM_ORIGIN`; Express remains the sole authentication/session owner. Next.js receives no Cognito client secret or cookie keys and never decrypts token envelopes. Credentials transit the HTTPS transport to Express/Cognito without persistence or logging.

Authentication endpoints under `/api/v1`:

| Method | Path                      | Purpose                                                          |
| ------ | ------------------------- | ---------------------------------------------------------------- |
| GET    | /auth/csrf                | Signed, browser/login-bound CSRF bootstrap                       |
| POST   | /auth/register            | Register email/password/name                                     |
| POST   | /auth/verify-email        | Confirm email code                                               |
| POST   | /auth/resend-verification | Request another code                                             |
| POST   | /auth/login               | Set token cookies and return safe profile/expiry                 |
| POST   | /auth/refresh             | Renew access from the HttpOnly refresh cookie                    |
| POST   | /auth/logout              | Revoke this login, clear cookies and attempt provider revocation |
| GET    | /auth/me                  | Verified local profile/expiry                                    |
| POST   | /auth/forgot-password     | Request recovery code                                            |
| POST   | /auth/reset-password      | Set new password and invalidate affected logins                  |

- Access and refresh tokens live in separate AES-256-GCM authenticated-encrypted HttpOnly cookies. Production uses host-only Secure/SameSite=Lax cookies: `__Host-doxai_access` and `__Host-doxai_context` at `/`, `__Secure-doxai_refresh` at `/api/v1/auth`, and `__Host-doxai_csrf` at `/`. Local HTTP uses unprefixed names. The context contains only login ID/sub/expiry; the extra CSRF cookie contains a browser nonce/binding, never a provider token. Per-cookie issuance is bounded below 4 KiB and incoming Cookie headers at 14 KiB; duplicates are rejected.
- Express verifies the Cognito access JWT with aws-jwt-verify (issuer/signature/expiry/client ID/token use), checks the cookie/context binding, and checks token-free PostgreSQL AuthGrant revocation/expiry metadata. Login obtains matching verified email/sub through Cognito GetUser and provisions User idempotently. An ID/refresh token or browser Authorization/identity header never grants API access.
- Access cookies expire no later than the JWT. Login has an absolute eight-hour maximum, additionally capped by `AUTH_REFRESH_MAX_AGE_SECONDS` (default one day; configure it no longer than the provider's actual refresh lifetime). Refresh cannot slide that login deadline. Cognito refresh rotation and remembered devices must be disabled; an unexpected rotated token fails closed. Unsupported MFA/new-password challenges return an explicit error without cookies.
- Protected middleware returns `ACCESS_EXPIRED` before running the handler. The browser coalesces an explicit POST refresh, then retries the original operation at most once with the same body/request ID. Invalid/expired refresh clears cookies/revokes its login; transient provider failures preserve refresh credentials and return 503. Tokens never appear in JSON, URLs, logs or browser persistence. Profile JSON contains only user ID/name/email and login/access expiry.
- Logout revokes the current AuthGrant first, attempts Cognito refresh revocation even if database revocation fails, and always clears matching cookie paths. Provider failure returns `providerRevocation: unavailable` with confirmed local logout. Database failure returns retryable `LOGOUT_REVOCATION_UNAVAILABLE`/503 and does not claim durable revocation. Delayed refresh responses can still set stale cookies, but revoked login metadata prevents their use in DoxAI. Offline JWT verification elsewhere and previously issued S3 capabilities retain their documented expiry limits. Native BroadcastChannel carries only a signed-out notification across tabs; no token is shared.
- Password-reset generation/pending metadata fences concurrent login/refresh. An uncertain provider/reset-write outcome blocks affected existing logins; after a provider timeout plus a 30-second recovery grace, a fresh password-verified login can revoke older grants and clear the fence. Hashed identity metadata is pseudonymous, not anonymized. It uses a stable pool/email hash so rotating cookie/CSRF keys does not change identity lookup. AuthGrant records expire after the login deadline plus a one-day cleanup retention; the existing worker prunes metadata and rate buckets in bounded batches.
- All mutations, including pre-login auth endpoints, require an exact allowlisted Origin, JSON and a signed context-bound `X-CSRF-Token`. Obtain the token from `/auth/csrf` using credentialed fetch; keep it only in memory. Bootstrap requires a trusted Origin when present. In same-origin-proxy mode only, a missing Origin is accepted for GET bootstrap with Sec-Fetch-Site=same-origin, Sec-Fetch-Mode=cors/same-origin and Sec-Fetch-Dest=empty; mutation Origin checks never use this exception. CORS preflight is handled without authentication/business mutations. API responses use `private, no-store` and `no-referrer`.
- Redis is **exclusively BullMQ infrastructure**, with no session/token store or application limiter. PostgreSQL atomic fixed windows enforce upload/download/chat limits and auth abuse controls. Queue readiness uses the BullMQ-owned connection and a bounded probe; authentication/profile/CSRF/logout do not await Redis. Dependency readiness can still report a queue outage while auth endpoints respond.

Auth abuse defaults are defined once in `modules/auth/routes.ts`: IP/identifier limits per fixed window are register 10/3 per 15 minutes, login 30/10 per 15 minutes, verification 30/10 per 15 minutes, resend and forgot-password 10/3 per 15 minutes, password reset 20/5 per 15 minutes, refresh 120/20 per minute, logout 60/20 per minute, and CSRF bootstrap 120 per IP/minute (plus the same per-login limit when present). Active logins default to ten per user. Existing uploads default to ten/minute, grants thirty/minute and chat ten/minute. Fixed-window boundaries can allow a short burst across adjacent windows. Auth error responses minimize enumeration, but verification/account states and timing are not proof of complete enumeration resistance.

Next.js uses native external rewrites for `/api/v1/:path*`. Its small `proxy.ts` filters unrelated platform cookies/Authorization and bounds cookie size before forwarding opaque DoxAI cookie envelopes. It retains legacy-cookie expiry on UI pages. It does not decrypt credentials, verify JWTs, refresh tokens, call Cognito or store sessions. Express issues and clears host-only frontend cookies through this same-origin transport. S3 file transfers remain direct and outside the rewrite.

## Environment and existing-resource configuration

Use the complete [.env.example](.env.example) for defaults. Local launchers pass only the required process allowlists. Existing local `.env` files keep their values; migration added missing cookie keys locally without printing them. Remove unused `AUTH_SECRET`, `AUTH_COGNITO_*`, `COGNITO_DOMAIN` and server-only Next.js `API_URL` settings after cutover.

- Next.js: server-only `API_UPSTREAM_ORIGIN`, with no trailing slash/path/query/embedded credentials. Use `https://15.207.16.133` for the approved production target; local host dev defaults to http://localhost:4000 and local Compose sets http://api:4000. Production requires HTTPS. Browser code always uses relative /api/v1; the old NEXT_PUBLIC_API_URL is ignored and can be removed. Changing the upstream requires a frontend rebuild.
- Express: `WEB_URL`, `API_ORIGIN`, exact `CORS_ALLOWED_ORIGINS`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_CLIENT_SECRET`, `AWS_REGION`, independent cookie/CSRF keys, auth limits, PostgreSQL, BullMQ/S3/OpenAI settings. Never forward auth secrets to Next.js or the worker. Rotating the cookie key forces re-login; retain the same configured key across API instances until deliberately rotating it.
- `TRUST_PROXY_CIDRS` is empty by default, so spoofed forwarding headers do not change rate-limit identities. Configure only the actual Nginx proxy IP/CIDRs during deployment; never use unconditional trust. Worker receives only its PostgreSQL/BullMQ/S3/OpenAI settings.
- Cognito: an email-based, case-insensitive confidential user-pool app client with `ALLOW_USER_PASSWORD_AUTH`, self-registration/email verification, password recovery, user-existence protection and token revocation enabled. Set password rules to at least eight characters. Configure bounded refresh lifetime (initial target one day), access lifetime at most one hour, no refresh rotation and no remembered devices. GetUser requires its Cognito user-admin access-token scope. No hosted login domain, OAuth callback or logout URL is used by this SDK flow. Do not edit cloud resources without explicit approval.
- S3: private bucket, blocked public access/ACLs, encryption, HTTPS-only policy and least-privilege prefixes. Use local authorized AWS credentials and production EC2 roles. Restrict S3 CORS to exact frontend origins with POST/GET/HEAD/range support and required exposed response headers. S3 transfers omit application cookies.

Production now uses the approved same-origin API surface at https://doxai-liart.vercel.app/api/v1. Compose derives public API_ORIGIN and exact CORS from WEB_URL; AUTH_TRANSPORT=same-origin-proxy requires the production public origins to match exactly. EC2_PUBLIC_IP configures Nginx and the separate upstream TLS endpoint, not cookie scope. Let’s Encrypt supports free short-lived IP certificates, so no purchased domain is needed. Certbot is pinned to 5.4.0 and renewal remains mandatory. See the local operator guide for exact commands; no certificate was issued during implementation.

Nginx still overwrites incoming forwarding chains. IP-based auth throttles therefore see Vercel egress IPs and can conservatively group multiple users; per-user/identifier/login limits remain enforced. Do not trust arbitrary client X-Forwarded-For to bypass this restriction. Hosted proxy/header behavior and real Cognito success remain deployment acceptance work.

No cloud configuration or resource provisioning was performed. Provider placeholders support local readiness and controlled `AUTH_NOT_CONFIGURED` responses; live registration/login/verification/refresh/revocation remain unverified until an authorized existing-resource run. Never add backend secrets to NEXT_PUBLIC variables or Git.

## Storage and document ingestion

The internal storage service persists upload intents before issuing size-constrained, encrypted S3 POST grants to random staging keys. Quota reservations serialize per user and idempotency keys prevent duplicate intents. Finalization freezes the observed ETag/source version, copies within S3 into a browser-inaccessible canonical key, then conditionally creates one PENDING version using an expiring attempt lease. Interrupted copies and stale/cancelled attempts retain durable keys for later reconciliation. Recovered attempts cannot select new staging bytes. Same-document version pointers are enforced with composite foreign keys.

Requesting a replacement grant preserves the current document; successful finalization clears the active pointer atomically. Download signing checks ownership and active READY status under a document lock, pins the object version and fixes expiry at authorization time. Upload grants last at most five minutes; downloads at most 60 seconds. Existing grants, active transfers and already downloaded bytes cannot be recalled by application revocation alone.

Upload initiation/completion and status/retry APIs are enabled. A separate BullMQ worker downloads only frozen canonical bytes, validates size, SHA-256 and PDF signature, extracts text in a terminable child process, chunks by tokens and batches embeddings. Attempt-scoped staging, document/version locks, expiring database leases and fencing protect atomic chunk/READY/active-version publication. Retrieval and answer generation are implemented in Express; the full chat UI remains a later milestone.

A database-leased reconciler requeues pending work after Redis/enqueue loss, recovers expired attempts/finalizers, cleans abandoned staging and canonical copies and removes stale chunk staging. Terminal upload inventory is retained and rechecked every five minutes after grant expiry plus a five-minute transfer grace, including all S3 object versions. Cleanup failures retain a sanitized code and are retried. Existing completed canonical versions are preserved; cleanup can prune orphan versions while retaining the exact published version. Full document deletion, conversation invalidation and backup recovery remain later milestones.

The lifecycle lock order reserves a user quota row first when needed, then sorted conversation rows when those exist, sorted document rows and version/attempt rows. Never acquire a user/conversation lock after a document lock. The current services do not hold database locks over S3, Cognito or other external calls.

## Validation

```sh
npm run check
API_UPSTREAM_ORIGIN=https://15.207.16.133 NEXT_TELEMETRY_DISABLED=1 npm run build
```

Production builds validate the server-only HTTPS upstream; no request to that upstream is made by the build. Use the actual trusted HTTPS endpoint when deploying. `npm run check` runs ESLint, strict TypeScript for all workspaces and Prettier. CI runs these checks, builds, dependency auditing and Compose readiness, plus the focused RAG generation regression suite.

Automated test files, Vitest/Supertest/Vite test tooling, test scripts/configs and test-only packages were removed at the user's request. The user subsequently approved the focused structured-generation/citation regression suite (`npm run test:rag -w @doxai/api`), using Node’s built-in runner and existing tsx. Broader test authoring remains scheduled after MVP deployment and explicit approval. Runtime health checks and manual review remain in place. Earlier test execution records in PLAN.md are historical.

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

Foundation, authentication, private storage and ingestion are implemented with local validation; real-provider ingestion acceptance remains pending configuration. RAG, conversations, citation metadata/exact-version file grants and the frontend workspace are implemented; authenticated browser/provider acceptance remains pending. Source configuration is capability-named, the frontend uses shadcn/ui, and automated testing is deferred until after MVP deployment. No cloud deployment or provisioning has been authorized by this update.

Open the UI at `http://localhost:3000`. To preview on another port, stop the existing Next.js development server first, then run `PORT=3001 WEB_URL=http://localhost:3001 npm run dev --workspace=@doxai/web`; Next.js permits one development server per application directory. An earlier Docker refresh encountered a BuildKit storage I/O error. The subsequent database-relocation image build and Compose startup succeeded with the existing volumes; no Docker data was pruned.

## Backend module layout

`apps/api/src/app.ts` composes middleware and routers. Auth, documents and health each keep routes and handlers in their module folders. Auth/document validation lives in separate `validation.ts` files; services own business logic. Cognito verification and S3 access live under `infrastructure`, with centralized HTTP error handling under `middleware`.

The API development launcher passes an explicit backend allowlist including its Cognito client secret and cookie keys. The web and worker launchers exclude those secrets. Express cookie middleware verifies identity; invalid/expired access returns 401 and verifier/database outages fail closed. See the authentication section for current deployment and revocation rules.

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

The API now supports `POST /api/v1/conversations` with `{title?}`, `GET /api/v1/conversations`, `GET /api/v1/conversations/:id/messages?before=<messageId>`, `POST /api/v1/conversations/:id/messages` with `{requestId, question, documentIds?}`, `DELETE /api/v1/conversations/:id` with `{}`, and `GET /api/v1/citations/:id`. Browser requests call these Express `/api/v1/...` paths directly with credentials and CSRF protection. Selected document IDs are optional, unique, owned and limited to five; omission searches the owned READY corpus (at most 50 documents). Unavailable/foreign resources fail closed. The browser workspace integrates these APIs as described below.

Conversation creation is bounded to 50 per user and 100 turns per conversation by default. One generation lease per conversation and one active chat per user prevent overlapping turns; global concurrency defaults to four. Capacity leases are independent of conversation rows, so deleting a conversation cannot bypass the limit while its provider call is still in flight. `requestId` is unique per conversation and its question/selection fingerprint must match on replay. Completed requests return the stored result, pending requests return 409, and failed replays do not call the provider again; submit a new request ID to retry a failed turn. Expired PENDING turns are excluded from history and are marked failed when the next turn is admitted. Pending user/assistant rows are not authoritative answers; both publish their terminal state atomically with answer/citation/source validation. Message pagination uses stable turn/position order, a ten-message maximum and a 96 KiB payload cap.

Semantic retrieval uses parameterized, exact pgvector cosine search and keyword retrieval uses PostgreSQL full-text search. Both scope ownership, non-deleted documents, active READY versions and the selected version snapshot before ranking/limiting. Each returns at most 20 candidates by default. Reciprocal Rank Fusion deduplicates candidates and selects at most eight within the prompt byte budget. Recent user questions expand follow-up retrieval; bounded recent answers resolve references but are explicitly non-authoritative. Inactive, superseded or deleted history dependencies are excluded, and explicit document selection also limits eligible history.

Generation uses configurable `OPENAI_CHAT_MODEL` (default `gpt-4.1-mini`) with strict JSON output, no tools, no streaming and no SDK retries. Source text, names and history are untrusted data. Validated answers require supplied source IDs, matching inline/citation-array markers, supporting quotes present under NFKC/whitespace normalization and citations for each sentence. Invalid output gets one corrective attempt, then a fixed insufficient-evidence response. Provider failures produce sanitized errors rather than fabricated answers. Citation structure/quote checks cannot prove semantic entailment; actual answer correctness, prompt-injection robustness and retrieval recall still need evaluation.

The final transaction locks the user, conversation, sorted documents and versions; rechecks the generation attempt/lease, current ownership, deletion and active READY state; revalidates exact chunks/quotes; and commits both messages, all citations and direct/inherited MessageSource dependencies together. All supplied sources are tracked, including uncited chunks and historical dependencies. Existing replacement finalization now locks affected conversations before the document, marks dependent turns OUTDATED and revokes citation availability in that same transaction. Replaced chunk cleanup can null citation chunk IDs without losing historical snapshots/version dependencies. Conversation reads hide all conversations dependent on deleted sources, and deleting a conversation cannot let an in-flight generation recreate it. Full physical document deletion and backup cleanup still belong to their later milestone.

Chat defaults are in `.env.example`: ten requests/minute, a 45-second request deadline, ten seconds per provider call, at most 1,200 output tokens, 4,000 question bytes, 6,000 retrieval-query bytes, 16,000 context bytes, 6,000 history bytes and 30,000 total prompt-text bytes. UTF-8 byte budgets conservatively bound input tokens without reintroducing expensive synchronous tokenization on the API event loop. Each admitted provider-backed turn reserves the worst case for query embedding, two prompt/output calls and protocol/schema overhead against a one-million-token per-user UTC-day budget. Reservations, including failed/unused allowances, remain charged until the next day; this deliberately favors bounded cost over maximizing requests. Provider placeholders allow startup and safe no-document abstention, but READY-document requests require a real configured key.

Browser chat requests have a 60-second client deadline; Express retains its 45-second chat and bounded provider deadlines. Other browser control requests default to 30 seconds. There is no Vercel authentication/API forwarding hop. Client disconnects propagate cancellation to bounded provider calls. No provider key/token appears in browser responses, URLs or logs. Citation metadata returns current availability without file bytes or grants. The separate citation-file endpoint reauthorizes exact-version access for the source viewer.

Current validation includes static/type/format/production builds, Prisma generation/validation, the additive local conversation migration, compiled Docker worker health, read-only scoped SQL execution, manual citation/quote/marker rejection examples and unauthenticated/CSRF HTTP checks. Real hosted Cognito/S3/OpenAI grounded-answer acceptance and automated negative-authorization, race, prompt-injection, load and recovery coverage remain unverified. No cloud resources were provisioned and no test suites, mocks or test fixtures were added.

## Frontend workspace

The interface uses shadcn/ui buttons, cards, badges, input/textarea styling and shared theme tokens, with a forest sidebar, light workspace, responsive layouts and native modal dialogs. There is no sample-user mode or authentication bypass.

- `/` routes an existing verified login to `/dashboard`; `/auth` provides custom sign-in, registration, verification/resend and recovery forms backed by Express/Cognito SDK APIs. Sign-out calls the CSRF-protected Express logout API and displays partial-revocation notices when needed.
- `/dashboard` shows owned document/ready counts, recent conversations and upload/new-chat actions.
- `/documents` lists names, sizes, versions and processing state, with search/status filters, direct S3 upload/replacement, version history, failed-processing retry and PDF access. Polling is five seconds while processing, then thirty seconds for cross-tab/lifecycle refresh; hidden tabs pause requests and focus rechecks the session. If upload transfer succeeded but completion failed, retry checks the same durable intent.
- `/chat` and `/chat/:id` provide conversation navigation, paginated history, an accessible composer, all-ready or explicit 1–5 document context, pending/failed/abstention/outdated states, and citation/source inspection. Each turn uses a UUID request ID. The recovery control reuses its question/selection/request ID rather than silently generating a new answer. Answers render as escaped text with server-indexed citation buttons; uploaded HTML and arbitrary Markdown links are never executed.
- A source opens a controlled PDF.js canvas at the cited page, with page navigation, accessible extracted text, download and explicit grant renewal. Only page content is rendered; PDF scripting, XFA, interactive annotations and embedded links are not enabled. Range loading is supported, streaming/prefetch are disabled, and S3 must expose `Accept-Ranges`, `Content-Length`, `Content-Range` and `ETag` for the exact frontend origins. The pinned worker/font/CMap/WASM/ICC assets are copied into ignored `apps/web/public/pdfjs/6.5.438` by the web launcher during dev/build/start, without a third-party CDN.

`GET /api/v1/citations/:id/file` authorizes a specific citation under user → conversation → sorted document → sorted version locks, rechecks every direct/inherited dependency and the citation availability, then signs the exact canonical object/storage version outside the transaction. It shares the existing download-grant budget. Both this route and document-file grants return the authorized application `versionId`; citation metadata alone never authorizes file access. Replacements cannot silently redirect a citation viewer to a new PDF. Express authorizes the direct API path; grants/profile data use private no-store responses, and pages declare no-referrer. Signed URLs stay in short-lived browser effect/download state, never browser storage or chat messages. An existing grant/transfer still cannot be recalled immediately.

Document deletion confirmation is present but its destructive action is disabled and explicitly reports that deletion has not occurred. Durable deletion/journal/cleanup is the next authorized milestone; conversation deletion already uses its existing API. No document DELETE route, deletion worker or cloud resource was added here.

Local checks cover lint/strict types/formatting/builds, route/asset readiness, unauthenticated and missing-CSRF boundaries, plus signed-out desktop/mobile visual/navigation review. Placeholder Cognito/S3/OpenAI configuration prevents claiming the complete authenticated upload-to-answer/citation/range/renewal workflow has passed. Those manual acceptance checks remain outstanding; automated suites remain deferred until after MVP deployment.

Structured-generation correction: the provider supplies plain-text segments with source IDs; Express renders inline citation markers and validates exact supporting quotes before committing. Invalid responses receive one retry with specific validation feedback. Exhausted invalid output returns `GENERATION_VALIDATION_FAILED` (502), distinct from genuine insufficient evidence. Retrieval thresholds and lifecycle validation are unchanged. Previously saved abstentions are historical results; submitting a new question creates a fresh request rather than rewriting history.

## Deployment preparation

The local operator guide at docs/DEPLOYMENT.md contains the ordered Vercel/EC2 walkthrough; it is intentionally excluded from Git at the user’s request. Use Dockerfile.production, docker-compose.prod.yml and .env.production.example for the backend; retain the existing local Compose setup for development. The frontend is already deployed on Vercel according to the user; retain its dashboard configuration. The local apps/web/vercel.json override is intentionally excluded from Git. No actual deployment/provisioning is included. Phase 6 is deferred and document deletion remains unavailable. Local production-configuration validation and its limits are recorded in PLAN.md section 25; encrypted backups, real provider/TLS/browser acceptance, monitoring and recovery remain prerequisites before accepting production user data.

## Approved same-origin transport

The current deployment target is browser → https://doxai-liart.vercel.app/api/v1 → Next.js/Vercel rewrite → https://15.207.16.133/api/v1 → Nginx → Express. Domain-free TLS uses a free Let’s Encrypt short-lived IP certificate; see https://letsencrypt.org/2026/03/11/shorter-certs-certbot. Native rewrite behavior is documented at https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites. Cookies remain authenticated-encrypted, Secure, HttpOnly, SameSite=Lax and host-only to the frontend; no token JSON/storage or SameSite=None workaround is introduced. Local validation and remaining limits are in PLAN.md section 27. The ignored local docs/DEPLOYMENT.md guide contains exact update/issuance/renewal/Vercel commands. It remains excluded from Git at the user’s request, as does the local Vercel JSON override.
