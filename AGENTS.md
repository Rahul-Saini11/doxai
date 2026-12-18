# Project instructions

DoxAI — Chat With Your Documents. Use [PLAN.md](PLAN.md) as the roadmap and source of truth for requirements. Keep [README.md](README.md) focused on the product; record design choices in [docs/DECISIONS.md](docs/DECISIONS.md) and genuine AI mistakes in [docs/AI_LOG.md](docs/AI_LOG.md).

## Scope and workflow

- Inspect existing code and read PLAN.md before changing implementation. Work within the authorized scope; do not start another milestone or change architecture without approval.
- The MVP is deployed. **Phase 6 remains deferred:** do not implement document deletion or claim its lifecycle cleanup is complete. Existing replacement primitives are not the completed milestone.
- Deployment, cloud provisioning, commit and push each require separate user approval. Keep `docs/DEPLOYMENT.md` and `apps/web/vercel.json` ignored and out of commits/pushes.
- Preserve user changes, applied migrations, existing data and secrets. Never reset databases or rewrite deployed migration history as cleanup.
- Run lint, strict types, formatting and relevant builds for code changes; check consistency/links/formatting for docs-only changes. Fix failures and report actual executed results, blockers and limitations. Update progress after milestones; distinguish direct observations from user confirmations.
- Broad automated testing remains deferred until explicitly approved, even after deployment. Do not add unrelated test sources, fixtures, runners, scripts or test-only packages. The user-authorized structured RAG/citation regression suite is the narrow exception: use Node's runner and existing tsx, without new dependencies.
- Prioritize privacy, source integrity and data consistency. Implemented code and historical checks do not prove security, semantic correctness or recovery acceptance.

## Engineering

- Use strict TypeScript; avoid `any` unless justified. Prefer simple, maintainable domain code and avoid unnecessary abstractions/dependencies.
- Use npm workspaces and one root `package-lock.json`; no pnpm/Yarn. Install dependencies in the owning workspace.
- Retain the modular monolith and independently deployable Next.js/Express applications. Use capability names in code; milestone labels belong only in planning/progress docs.
- Keep domain routes, thin handlers, separate validation and business services in backend modules. `app.ts` composes middleware/routes. Separate database, storage, queue and AI integrations.
- Keep Prisma schema/migrations/generated client/integration and dependencies inside `apps/api`; do not create a database workspace.
- Use shadcn/ui components and shared theme tokens. Do not use LangChain or ready-made RAG frameworks.

## Architecture and infrastructure

- Next.js runs on Vercel; Express, worker, PostgreSQL/pgvector, Redis and Nginx run as separate EC2 Compose containers. Retain this topology and minimize costs.
- Express owns authentication, authorization, lifecycle, S3 grants, retrieval and all business logic. Next.js is UI plus the approved thin `/api/v1` transport proxy: never decrypt token cookies, call Cognito, verify JWTs or implement sessions there. Do not reintroduce Auth.js.
- Browser API requests use relative paths with credentials. PDF bytes transfer directly to/from private S3; never route them through Vercel.
- Redis is exclusively BullMQ: no sessions, token caches or application counters. Use atomic PostgreSQL rate limits and token-free `AuthGrant`/`AuthIdentityFence` metadata; clean them in bounded worker batches.
- Use separate local/production Compose configurations, persistent PostgreSQL/Redis volumes, AOF/noeviction Redis, health checks and restart policies. Keep database/Redis/API ports private.
- Gate API/worker on healthy dependencies and a successful one-shot migration. Use the same compiled non-root image with separate commands, bounded resources, runtime reconnect/backoff and graceful shutdown. Separate migration/runtime database roles.
- Use least-privilege EC2 IAM roles, not production static AWS keys. Use trusted Let's Encrypt IP-certificate HTTPS, Certbot 5.4+ webroot support, automated short-lived renewal/reload and expiry monitoring. Never bypass TLS verification or use self-signed production certificates.
- Volumes are not backups. Preserve encrypted off-instance backups, documented retention/RPO/RTO, migration failure/rollback procedures and offline deletion-journal reconciliation requirements in PLAN.md. Monitor queue/cleanup lag, resources, backup age and certificate expiry.

## Authentication and request security

- Use custom Express/Cognito SDK APIs. Access and refresh tokens live only in separate purpose-bound authenticated-encrypted HttpOnly cookies; never persist passwords/provider tokens in PostgreSQL, Redis or browser storage, or expose them through JSON, logs, URLs or referrers.
- Verify access-token issuer, signature, expiry, client ID and token use after decryption. Bind to verified Cognito sub and unexpired/unrevoked login metadata. Never authorize with client identity headers, refresh tokens or ID tokens.
- Production cookies: Secure, SameSite=Lax, host-only, explicit paths/expiry. Use `AUTH_TRANSPORT=same-origin-proxy`, public `API_ORIGIN=WEB_URL` and one exact allowed browser origin. The trusted EC2 HTTPS upstream is separate from the cookie origin. Do not broaden Domain or switch to SameSite=None.
- Protect every mutation, including pre-login auth, with exact Origin and signed context-bound CSRF. Only GET CSRF bootstrap may omit Origin in proxy mode with strict same-origin Fetch Metadata; never extend this exception to mutations or override a present untrusted Origin.
- Use exact credentialed CORS, explicit methods/headers, preflights and `Vary: Origin`; no wildcard credentials. Disable shared caching for auth, authenticated JSON, grants and proxy errors. Filter unrelated cookies/Authorization at the proxy.
- Keep localhost development on the same hostname; insecure cookies are allowed only for explicit localhost HTTP. Trust only actual proxy CIDRs, not arbitrary forwarded identity/IP headers.
- Preserve the original absolute login/refresh deadline. Non-rotating Cognito refresh remains the initial design; enabling rotation requires tested shared coordination and an approved decision. Process-local locks/browser coalescing are not security coordination.
- Logout revokes current-login metadata, attempts provider revocation and clears exact cookie attributes. Fence refresh/logout/reset races in PostgreSQL without locks spanning provider calls. Disclose partial revocation and raw-JWT/issued-S3-grant expiry limits.
- Bound request bodies, cookies/headers, provider calls, pagination, active logins, quotas, backlog and AI budgets. Scope environment validation/secrets to the process needing them; never expose backend secrets through `NEXT_PUBLIC_*`.
- `.env.example` must contain placeholders/defaults only, one definition per variable. Document production/Compose overrides separately. Never commit credentials or print expanded secret-bearing configuration.

## Documents, sources and workers

- Enforce ownership on every protected resource and filter retrieval by user/non-deleted document/active READY version before ranking/LIMIT. Use parameterized SQL.
- Treat document bytes/metadata/content as untrusted. Persist upload intents before presigning staging-only, size-constrained POST grants (≤5 minutes); freeze canonical bytes with conditional S3 copy. Verify actual PDF signature, SHA-256, size/pages and parser limits before READY/download access.
- Recheck ownership/lifecycle at completion and each exact-version download grant (≤60 seconds). Never accept arbitrary client keys, reveal AWS credentials or log signed URLs/fields. Use exact S3 CORS and private no-store/no-referrer responses; issued grants/transfers/downloaded bytes cannot be instantly recalled.
- Keep durable inventory of PENDING versions, intents and cleanup. Reconcile enqueue/Redis failures, abandoned copies, stale attempts and late external writes beyond expiry plus grace, including S3 object versions.
- Run one ingestion job per version in an independent worker. Use database leases/attempt fencing and atomic chunk/READY/activation publication; BullMQ jobId alone is insufficient. Bound retries/concurrency; stale or deleted work cannot publish.
- Parse/tokenize in a terminable child with time/memory/output limits and no secrets. Keep the worker event loop and health renewal responsive during parsing/cleanup.
- Follow PLAN.md's shared lock order for answer commits, publication, replacement and future deletion. Never hold lifecycle locks over AI/storage/provider calls.
- Persist all direct/inherited source dependencies, including uncited context. Atomically revalidate sources/citations and commit messages. Exclude inactive/deleted/superseded history; preserve unavailable citation snapshots during replacement cleanup.
- Generate structured segments/source IDs, construct markers in Express and validate quotes/coverage. Never fabricate citations or weaken thresholds/validation to force an answer. Distinguish insufficient evidence from generation-validation failure.
- Keep uploaded text escaped and PDF scripts/XFA/interactive annotations disabled. Signed grants remain transient, never browser persistence or chat content.
- Future deletion must remove affected conversations/derived content, retain durable cleanup inventory and export a minimal independent deletion journal before acknowledging acceptance. Keep journal retention beyond backups; restore offline and reconcile deletion/pending work and revoked logins before reopening traffic.

## Testing backlog and completion

When separately authorized, cover negative tenant access, Cognito/CSRF/CORS/cookie/refresh/logout races, token non-disclosure, PostgreSQL limits/Redis independence, upload replay/finalization/grant expiry, replacement/deletion/inherited sources, worker retries/stale publication/Redis loss, prompt injection/citations, Linux parser limits, migration failure and timed deletion-safe recovery. Use appropriate external-service mocks and disposable data; do not run destructive cases against live user data.

A scoped feature is complete after implementation/error handling, required static/build/manual checks and an honest limitations report. Broader automated acceptance and operational recovery remain separate work; never claim unexecuted checks passed.
