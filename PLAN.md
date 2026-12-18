# DoxAI roadmap

Build a private PDF workspace that answers questions with verifiable citations. This plan describes the current design and remaining work. Earlier Auth.js/session-BFF designs are superseded; use custom Express/Cognito authentication and the approved thin Next.js proxy.

## Current status

As of 17 December 2026, the MVP is deployed at https://doxai-liart.vercel.app. Phase 6 remains deferred. Deployment does not establish full security, concurrency, recovery or capacity acceptance.

| Milestone                                  | Status                                  | Delivered or remaining scope                                                                  |
| ------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------- |
| Phase 1 — Foundation                       | Complete                                | npm workspaces, strict TypeScript, lint/format, local Compose, health and migration gates     |
| Phase 2 — Authentication and storage       | Complete                                | Express/Cognito APIs, encrypted cookies, PostgreSQL revocation/rate limits, private S3 grants |
| Phase 3 — Document ingestion               | Complete; sample deployed flow verified | Durable uploads, isolated PDF processing, chunks, embeddings, worker reconciliation           |
| Phase 4 — RAG and citations                | Complete; sample answer verified        | Scoped hybrid retrieval, structured generation, source validation and atomic answer commits   |
| Phase 5 — Frontend                         | Complete; sample deployed flow verified | Dashboard, document library, chat, citations and PDF viewer                                   |
| Phase 6 — Versioning and deletion          | Deferred; not started                   | Complete lifecycle cleanup, deletion queue/journal and derived-answer removal                 |
| Phase 7 — MVP deployment and documentation | Deployed; operations follow-up remains  | Vercel/EC2 HTTPS works; renewal, backups, monitoring and recovery need acceptance             |
| Phase 8 — Testing and security evaluation  | Awaiting separate approval              | Broader automated coverage, adversarial evaluation, concurrency/load and recovery drills      |

Existing replacement/version primitives do not complete Phase 6. Document deletion remains unavailable. Do not begin another milestone, deploy, provision, commit or push without separate approval.

## Architecture

- **Web:** Next.js, React, TypeScript, Tailwind CSS and shadcn/ui on Vercel.
- **Backend:** Express modular monolith; thin domain handlers, separate validation/services, independent BullMQ worker.
- **Data:** PostgreSQL/pgvector and Prisma inside `apps/api`; exact vector search plus PostgreSQL full-text search.
- **Integrations:** Cognito identity, private S3 documents, PDF.js extraction/viewing, OpenAI embeddings and generation.
- **Deployment:** one EC2 instance with separate API, worker, PostgreSQL, Redis and Nginx containers. API/worker/migrations share a compiled non-root image.
- **Transport:** browser `/api/v1/*` → Next.js/Vercel rewrite → trusted EC2 HTTPS → Nginx → Express. Browser PDF transfers go directly to S3.
- **Boundaries:** Express owns all authentication, authorization and business logic. Next.js forwards bounded metadata and opaque cookies; it never decrypts tokens or calls Cognito. Redis is exclusively BullMQ infrastructure.

Use npm workspaces, a single root lockfile and strict TypeScript. Keep the stack and deployment topology. Do not add LangChain, a separate database workspace or new infrastructure without approval.

Database invariants: use UUID keys, timestamps, indexed ownership/foreign keys and parameterized vector/full-text SQL. Enforce unique document/version numbers, version/chunk indexes and per-user upload idempotency keys; active/latest pointers must reference the same document. Keep attempt-staged chunks separate from published chunks. Citation snapshots retain version dependencies even when chunk links become null. Cleanup records must survive target deletion. The Prisma schema and migrations are the field-level reference, not duplicated model lists here.

## Authentication and API requirements

- Express/Cognito supports registration, verification/resend, login, profile, refresh, logout and password recovery. Login uses `USER_PASSWORD_AUTH` with server-computed `SECRET_HASH`; refresh uses `GetTokensFromRefreshToken`. Client ID/secret must belong to the configured pool/region.
- Verify access JWT issuer, signature, expiration, client ID and token use, then bind the Cognito sub to verified attributes and live `AuthGrant` metadata. Database/verifier outages fail closed; distinguish invalid credentials from unavailable verification.
- Keep access/refresh tokens only in separate purpose-bound AES-256-GCM HttpOnly cookie envelopes. No ID-token authorization, password database, token JSON, browser token storage or Redis sessions.
- Production cookies are Secure, SameSite=Lax and host-only: access/context/CSRF at `/`, refresh at `/api/v1/auth`. Reject ambiguous/oversized cookies; preserve exact names, paths and expiry when clearing.
- Keep the original absolute login deadline (default eight hours), capped by provider refresh lifetime. Refresh cannot extend it. Non-rotating refresh tokens and remembered-device/MFA/new-password challenge restrictions remain explicit; rotation requires approved shared coordination.
- Check token-free PostgreSQL `AuthGrant` revocation/expiry on protected requests. Fence refresh/logout and password-reset/login races using `AuthIdentityFence` metadata, without holding database locks over Cognito calls. Unknown reset outcomes fail closed; a fresh password proof after provider timeout plus recovery grace can reconcile them.
- Logout revokes current-login metadata, attempts provider revocation and clears every cookie. Distinguish provider-only failure from failure to confirm durable local revocation. Offline JWTs elsewhere and issued S3 grants retain their expiry limits.
- Require exact Origin and signed context-bound CSRF for every mutation, including pre-login auth. Only GET CSRF bootstrap in proxy mode may omit Origin with strict same-origin Fetch Metadata; a present Origin must match. Never synthesize mutation origins.
- Production `AUTH_TRANSPORT=same-origin-proxy`, `API_ORIGIN=WEB_URL` and exactly one allowed browser origin. Use credentialed restricted CORS/preflights, explicit methods/headers and `Vary: Origin`; never wildcard credentials or relax cookie Domain/SameSite. Local insecure cookies are only for explicit localhost HTTP.
- Client requests include credentials, coalesce refresh after `ACCESS_EXPIRED` and retry the original request once with the same idempotency key. Fence late responses and cross-tab signout. Never loop on expired refresh or authorization failures.
- Enforce ownership on every resource; client user IDs are never identity proof. Use parameterized SQL and bounded Zod validation, JSON bodies, pagination and external-call deadlines. Unknown/foreign resources return safe errors.
- Keep secrets process-scoped and out of `NEXT_PUBLIC_*`, logs, URLs, referrers and Git. Return only safe profile/expiry fields; use no-store for auth, authenticated JSON, file grants and proxy errors.
- Atomic PostgreSQL counters enforce auth/upload/download/chat limits, document quotas, bounded ingestion backlog, concurrent generation and AI budgets. Bounded worker cleanup prunes expired auth metadata and counters. Numeric defaults live in API configuration and `modules/auth/routes.ts`, not copied into multiple docs.

## Upload and worker requirements

1. Authenticate and validate metadata; reserve quota and persist an idempotent `UploadIntent` before issuing any grant. Replacement reservation alone must not revoke the current version.
2. Issue a size-constrained presigned POST for one random staging key, exact content type and at most five minutes. Never accept browser-provided bucket names or storage keys.
3. Browser uploads directly to S3 and calls completion with the intent ID. Claim finalization with a durable attempt token/lease; verify ownership, size/type and lifecycle.
4. Freeze the source ETag/storage version before copying to a browser-inaccessible canonical key. Use the frozen version or conditional copy; retries cannot select different bytes. ETag is a copy precondition, not PDF/hash validation.
5. Recheck attempt/ownership/lifecycle transactionally, publish one PENDING version and complete the intent. Repeated completion returns that version. Replacement acceptance clears the active pointer and invalidates dependent history atomically.
6. Enqueue one BullMQ job per version. PostgreSQL is durable work inventory; recover enqueue failures, Redis loss, abandoned finalizers, expired processing attempts and orphan copies in the existing worker.
7. Workers verify canonical bytes, SHA-256, actual size/PDF signature and usable page/text limits. Extract and tokenize in a killable, resource-bounded child with no secrets; preserve page numbers, paragraph boundaries and supported table relationships. Reject scanned/empty, encrypted, malformed and over-limit PDFs.
8. Stage chunks/embeddings per attempt, then atomically publish chunks, READY status and the active pointer after checking latest version, deletion state and the unexpired current attempt. Stale jobs cannot overwrite newer results or recreate deleted data.
9. Retry bounded transient failures with backoff; permanent invalid input fails without repeated processing. Manual retry reuses the same version and handles retained BullMQ jobs. Job IDs do not provide exactly-once execution.
10. Reconcile late staging/canonical writes beyond grant expiry plus transfer grace, including S3 object versions. Retain durable cleanup inventory until external cleanup succeeds. Keep worker health renewal separate from long reconciliation sweeps.

Defaults: 25 MB, 300 pages, 50 documents/user, 600-token chunks with 100-token overlap, 1,536-dimensional `text-embedding-3-small` embeddings, batches of 32, worker concurrency 1 and three job attempts. Configuration remains authoritative.

S3 stays private, encrypted and HTTPS-only with blocked public access and least-privilege production IAM-role access. Exact frontend CORS permits POST/GET/HEAD and PDF range headers; expose ETag/range response headers. CORS does not authorize objects. Never log grants or signed fields.

## Retrieval, generation and lifecycle requirements

- Filter semantic and keyword candidates by authenticated owner, non-deleted document, active READY version and explicit selection **before** ranking/LIMIT. Fuse/deduplicate with RRF; default 20 candidates per query and at most eight context chunks. Do not lower retrieval thresholds to mask generation errors.
- Use bounded eligible history to resolve follow-ups. Prior assistant answers are not evidence. Persist all direct and inherited `MessageSource` dependencies, including uncited supplied sources; exclude inactive/deleted/superseded history.
- Treat document text, filenames and history as untrusted data. The model has no tools/database access and must answer only from evidence, cite contradictions and abstain when evidence is insufficient.
- Provider output contains bounded `{ text, sourceIds }` segments and exact quotes. Express constructs sentence-level markers, rejects injected/unknown/duplicate/unused sources and validates normalized quotes, sentence coverage and size. Document names/pages come from database metadata.
- Retry invalid output once with specific sanitized feedback. Exhausted invalid generations return `502 GENERATION_VALIDATION_FAILED` and a FAILED turn. Empty context/valid abstention returns `INSUFFICIENT_EVIDENCE`. Never stream unvalidated answer tokens.
- Quote/reference validation does not prove semantic entailment. Retain correctness, recall, prompt-injection and abstention evaluation.
- A request ID binds one conversation/question/selection fingerprint. Terminal replays do not regenerate; changed payloads conflict. Explicit retry of a terminal generation failure uses a new ID; ambiguous network retries preserve the original.
- Bound conversation turn/capacity leases independently so deleting a conversation cannot release a running provider slot early. Daily budget reservations account for embedding and both possible generation calls, including failures.
- Commit paired messages, sources and citations atomically after ownership, attempt/lease and all direct/inherited lifecycle checks. No locks span AI calls. A deleted conversation cannot be recreated by a late answer.
- Authorize document/citation file access against the exact owned active READY canonical version and all inherited dependencies. Fix grant time at authorization; sign outside locks. Downloads last at most 60 seconds, with private no-store/no-referrer behavior.
- Historical citation snapshots and nullable chunk links survive replacement cleanup; retained metadata never grants file access. The controlled PDF.js viewer disables scripts, XFA and interactive annotations and keeps signed URLs transient.

**Shared lock order:** user quota/mutex row → global ingestion admission row when needed → affected conversations sorted by ID → documents sorted by ID → versions/attempts. Never acquire user/conversation locks after document locks. Replacement/deletion discovers affected conversations under the user mutex, locks before document mutation, rechecks dependencies and retries if the set grows.

For replacement, finalization clears `activeVersionId`, invalidates dependent messages/citations and publishes the new PENDING latest version atomically. Only successful processing activates it. Never silently reactivate an older version after failure.

## Phase 6 acceptance — deferred

Implement only after separate approval:

- Revoke owned document access transactionally; clear active pointers, fence uploads/workers, remove affected whole conversations and derived answers (including inherited dependencies), and create durable cleanup/tombstone records. Explain whole-conversation removal in the UI.
- Export a minimal independent S3 deletion journal **before** acknowledging DELETE with 202. Failed export leaves access revoked and returns a retryable failure; idempotent retries finish the same task. Do not put names, document text, prompts or tokens in the journal.
- Use a deletion queue to remove source/obsolete PDFs, S3 object versions, chunks, embeddings, citations and processing artifacts. Do not cascade away cleanup inventory prematurely; reconcile late external writes before completion.
- Preserve unavailable historical citation metadata during replacement, but remove affected conversations on deletion. Prevent stale answers, grants or workers from publishing after revocation.
- Document eventual cleanup, backup/provider retention and existing-grant limits. Already issued grants, active transfers and downloaded bytes cannot be instantly recalled.
- Expose truthful cleanup status and verify lifecycle races and deletion-safe recovery before claiming durable deletion complete.

## Deployment and operations

Frontend: https://doxai-liart.vercel.app. Current EC2 upstream: https://15.207.16.133. Keep its public IP stable; ownership/allocation type remains unconfirmed.

- Vercel receives only server-side `API_UPSTREAM_ORIGIN` plus UI/runtime settings. API/worker receive only their own secrets. `.env.example` defines local defaults; `.env.production.example` defines Compose overrides. Never overwrite existing environment credentials.
- Keep separate local/production Compose stacks, persistent PostgreSQL/Redis volumes, Redis AOF/noeviction, private data/API ports, health checks and bounded restart/reconnect/shutdown behavior.
- Gate API/worker on healthy dependencies and one successful migration task. Preserve applied migrations/data. Use separate migration/runtime database roles and schema-compatible rollback or forward-fix procedures; image rollback cannot undo migrations.
- Only Nginx exposes HTTP/HTTPS; restrict SSH. Use non-root bounded containers, rotating logs and no shared caching. Do not trust spoofable forwarding chains; current per-IP limits may group users behind Vercel egress addresses.
- Use publicly trusted IP-certificate HTTPS, Certbot 5.4+ webroot/shortlived support, persisted certificate state and automated renewal/reload. Keep port 80 reachable and alert with less than 48 hours remaining. Never disable upstream TLS verification.
- **Repository follow-up:** EC2 login required a larger upstream response-header buffer for encrypted cookies. User applied `proxy_buffer_size 16k`, `proxy_buffers 4 16k`, `proxy_busy_buffers_size 32k` and error-level diagnostics. These EC2 changes have not yet been incorporated into the repository template. Do not lose the fix on release.
- Verify encrypted off-instance daily backups, seven-day retention, RPO ≤24 hours and RTO ≤4 hours through a measured restore. These are targets, not achieved guarantees. Keep deletion journal retention beyond the oldest backup (initial target ≥8 days).
- Restore offline; reconcile journal, pending cleanup/uploads and grant expiry, and invalidate restored AuthGrant records before opening traffic. A backup must not resurrect deleted data or revoked logins.
- Monitor queue/cleanup lag, stale leases, AI spend, database connections, backup age, certificate expiry and host CPU/memory/disk with sanitized alerts. Renewal, restore, alert delivery and combined PDF/chat capacity remain unverified.
- Single EC2 is a single point of failure. Minimize costs; do not add managed databases/caches, load balancers, paid infrastructure or other services without approval.

`docs/DEPLOYMENT.md` and `apps/web/vercel.json` remain local/ignored at the user's request. Do not commit or push them.

## Validation record

Historical checks are evidence of specific runs, not guarantees for all inputs or current changes:

- Foundation through frontend implementation passed recorded lint, strict types, formatting, builds and local Compose/manual checks. Earlier removed test suites are historical only.
- Structured-generation correction: 24 authorized Node/tsx regressions passed; two original handbook questions passed real-provider replay with exact citations at the unchanged 0.65 semantic distance cutoff (keyword retrieval supplied their evidence). Diagnostic answers were not saved.
- Production file/proxy preparation passed isolated image/migration/worker/Nginx checks, negative Origin/CSRF/cookie/configuration checks and no-store verification. Local synthetic provider/certificate checks did not prove hosted success.
- 17 December 2026: direct live probes observed trusted EC2 HTTPS health 200, Vercel API health 200, CSRF 200 with Secure/HttpOnly/Lax host-only cookie and anonymous profile 401.
- 17 December 2026: browser verification uploaded the fictional sample handbook, observed Version 1 Ready, asked about annual leave, received the correct 24-day answer and opened the exact page-1 supporting sentence in the PDF viewer.
- User confirmed successful login and refresh/logout behavior. Automated refresh/logout race/revocation assurance and independent provider-revocation verification remain outstanding.

For implementation changes run `npm run check` and API/web production builds with a valid HTTPS `API_UPSTREAM_ORIGIN`. For docs-only changes check consistency, links and formatting. Report actual results and blockers; never claim unexecuted checks passed.

Cleanup checkpoint (17 December 2026): condensed this plan, agent instructions, current decisions and observed corrections; retained security/lifecycle requirements and distinguished deployed evidence from pending operations work. Moved frontend error presentation out of the transport client and shared upload response schemas across initial upload/completion retry. Lint, strict types, formatting, API/web production builds and repository documentation link checks passed. No new automated coverage, production changes, Phase 6 implementation, commit or push.

## Phase 8 backlog — approval required

Broad tests remain deferred until explicitly authorized even though the MVP is deployed. Keep the existing structured-generation exception (`npm run test:rag -w @doxai/api`, Node runner plus existing tsx); do not add unrelated runners, fixtures or test-only packages now.

- Auth: registration/verification/recovery, provider exceptions, token non-disclosure, access/absolute refresh expiry, transient failures, cookie limits/clearing, exact CORS/CSRF, logout/refresh/reset races, cross-tab late responses, PostgreSQL limits and Redis independence.
- Storage/lifecycle: tenant isolation, forged/oversized uploads, quota/backlog races, foreign/expired intents, duplicate finalization, frozen-source changes, interrupted copies, grant replay, late writes, exact-version/range/no-store access and expiry.
- Workers: duplicate delivery, retries, retained failed jobs, stale attempts, partial publication, Redis loss, shutdown/reconnect, cleanup races, parser resource limits and compiled Linux Prisma/PDF startup.
- Sources: replacement/deletion during generation/ingestion/download, inherited dependencies, unavailable citation snapshots, conversation deletion and no deleted-data resurrection.
- RAG: correct factual/table/multi-document/follow-up answers, malformed/fabricated citations, genuinely missing evidence, prompt injection, scanned/unsupported and long PDFs. Build roughly 30 evaluation questions and measure correctness, retrieval recall, citation quality, abstention and latency.
- Frontend: pagination/lifecycle refresh, accessible dialogs/drawers, mobile layout, provider/outage states, S3 CORS and header limits for real encrypted-cookie responses.
- Operations: migration failure gates, schema-compatible rollback, combined load/resource budgets, renewal regression, alert delivery and timed deletion-safe encrypted backup/restore drills. Use disposable data; never run destructive cases against live user data.

## Out of scope

OCR, DOCX/Excel ingestion, organization sharing, dedicated vector databases, cross-encoder reranking, agents, semantic answer caching, microservices and Kubernetes.

Completion requires verified behavior and documented limits, not merely implemented code. Prioritize privacy, source integrity and data consistency over availability or additional features.
