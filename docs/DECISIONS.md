# Technical decisions

Current decisions only. [PLAN.md](../PLAN.md) holds requirements, progress and acceptance; [AGENTS.md](../AGENTS.md) defines the working rules. Earlier Auth.js/BFF choices are superseded.

## One backend, independent deployments

Use a TypeScript modular monolith with domain routes, thin handlers, separate validation and services. Express owns business logic; a separate worker shares its codebase/image. Next.js deploys independently on Vercel; backend services share one EC2 Docker Compose host to limit cost. The single instance is a deliberate availability trade-off.

Use npm workspaces and one root lockfile. Prisma schema, migrations, generated client and database dependencies belong to `apps/api`, not a separate package. Preserve applied migration history. PostgreSQL/pgvector provides exact vector search and full-text search without a dedicated vector service.

## Express-owned Cognito authentication

Custom Express SDK endpoints handle registration, verification, password login/recovery, refresh, logout and profile. Cognito remains the password authority. Verify access JWTs and verified identity attributes, then bind them to token-free PostgreSQL login metadata. Auth.js, OAuth callbacks and a Next.js session backend are not part of the design.

Separate purpose-bound AES-256-GCM HttpOnly cookies protect access/refresh tokens. Production cookies are Secure, host-only and SameSite=Lax; refresh is scoped to `/api/v1/auth`. Preserve the original absolute login deadline. Non-rotating refresh avoids shared rotation races; enabling rotation requires an approved coordinated design.

`AuthGrant` fences logout/refresh; `AuthIdentityFence` fences password-reset/login races. Provider calls run outside locks and results are revalidated before issuing cookies. Uncertain reset outcomes fail closed. Provider and database revocation failures have distinct outcomes; local logout cannot recall raw JWTs accepted elsewhere.

PostgreSQL atomic counters enforce application/auth limits. Redis is exclusively BullMQ; no tokens, sessions or application counters. Cleanup is bounded in the existing worker. Hash-based identity metadata is pseudonymous, not anonymous.

## Same-origin transport and direct S3

Browser JSON/auth requests use relative `/api/v1` paths through native Next.js/Vercel rewrites to a fixed server-only HTTPS upstream. The thin proxy bounds cookie transport and drops unrelated platform cookies/Authorization. It never decrypts cookies, verifies JWTs, calls Cognito or implements sessions.

Express retains exact-Origin signed CSRF on every mutation and credentialed restricted CORS. Only GET CSRF bootstrap in proxy mode may accept missing Origin with strict same-origin Fetch Metadata. Public `API_ORIGIN` equals `WEB_URL`; EC2's HTTPS address is a separate upstream. Do not broaden Domain or use SameSite=None.

PDF bytes transfer directly to/from private S3 with short-lived grants. This avoids Vercel payload limits. API grants require ownership/lifecycle checks; S3 CORS permits exact frontend origins and required methods/range headers but does not grant object permissions. Signed capabilities cannot be recalled instantly.

## Durable uploads and isolated ingestion

Persist upload intents before presigning random staging keys. Freeze source ETag/version and conditionally copy inside S3 to canonical keys before PENDING publication. Database intent/attempt state accounts for copies that outlive a failed request.

BullMQ is delivery infrastructure; PostgreSQL is durable work inventory. Expiring leases, attempt fencing, attempt-scoped chunks and atomic READY/activation prevent partial or stale publication. A leased reconciler repairs enqueue/Redis failures and abandoned attempts and repeatedly cleans late external writes.

Parse, tokenize and chunk in a killable child with bounded time/memory/output and no secrets. Preserve pages and supported table relationships; reject unusable PDFs. Use 1,536-dimensional OpenAI embeddings and explicit cost budgets. Worker health renewal is independent of cleanup duration. Generate Prisma imports with JavaScript extensions and verify compiled worker startup.

## Evidence before answers

Use owned active READY versions in semantic/full-text queries before LIMIT; combine candidates with RRF and bounded context. History resolves references but is not evidence. Track all direct/inherited sources, including uncited context.

Request structured answer segments and exact source quotes. Express constructs inline markers and validates source/quote/sentence coverage; retry once with sanitized failure feedback. Invalid generation returns `GENERATION_VALIDATION_FAILED`, distinct from genuine insufficient evidence. Reference integrity does not establish semantic truth. Keep retrieval thresholds independent of generation formatting.

Request fingerprints prevent duplicate provider work; independent capacity leases survive conversation deletion. Publish paired messages/citations/dependencies in one lifecycle-checked transaction. Shared lock order is user → admission row if needed → sorted conversations → sorted documents → versions/attempts. No external calls under locks.

Replacement clears the active pointer and invalidates dependent history until the new version succeeds. Preserve unavailable historical citation metadata. Document deletion, independent journal export and durable source/derived cleanup remain deferred.

## Frontend and file viewing

Use shadcn/ui and shared theme tokens, typed response schemas, escaped text and transient file URLs. Keep request transport, error presentation and response validation in separate modules. Retain session fences, refresh coalescing, stable pagination cursors and lifecycle-aware history refresh.

A citation-file endpoint reauthorizes the exact version and all inherited dependencies. Render PDF.js page content with scripts/XFA/interactive annotations disabled, locally served worker/assets, accessible text and explicit grant renewal. Never substitute display metadata for file authorization.

## Releases and operations

Separate local/production Compose stacks. API, worker and one-shot migration share a compiled non-root image; healthy dependencies and successful migrations gate startup. Separate migration/runtime roles, bounded resources, reconnect/backoff, graceful shutdown and persistent volumes are required. Environment password edits do not rotate existing PostgreSQL roles.

Only Nginx exposes HTTP/HTTPS. Use trusted Let's Encrypt short-lived IP certificates, Certbot 5.4+ webroot support and automated renewal/reload. Monitor expiry within 48 hours; keep the EC2 IP stable. Nginx overwrites untrusted forwarding chains, so IP limits may group users behind Vercel egress.

Encrypted off-instance backups, retention, journal-aware offline restore and restored-login invalidation remain operational acceptance requirements. Volumes do not establish backups or availability. Schema rollback requires a compatible migration/forward fix, not just an older image.

Keep `docs/DEPLOYMENT.md` and `apps/web/vercel.json` local/ignored as requested. Future deployment/provisioning/commit/push actions need separate approval.

## Validation policy

Lint, strict types, formatting, builds, health checks and manual review remain required. Broad automated testing needs explicit post-deployment approval. The existing 24 structured-generation regressions are the narrow authorized exception and use Node's runner with existing tsx. Historical results are not current assurance.
