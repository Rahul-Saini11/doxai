# Project Instructions

## Project

DoxAI — Chat With Your Documents.

Use PLAN.md as the implementation roadmap and source of truth for project requirements.

The user approved the custom Express/Cognito authentication revision and it is implemented with local validation recorded in PLAN.md. Historical Auth.js/BFF records are superseded; do not reintroduce them. Live Cognito/provider acceptance and automated coverage remain unverified. Do not start Phase 6, deploy, provision cloud resources, commit or push without separate approval.

## Scoped regression-test authorization

The user explicitly authorized regression tests for structured RAG generation and citation validation on 12 December 2026. This narrow exception supersedes test deferral below for this fix only. Use the built-in Node test runner with existing tsx; no additional test packages are required. All other automated coverage remains deferred.

## Engineering principles

- Use TypeScript throughout.
- Enable strict TypeScript checking.
- Avoid `any` unless explicitly justified.
- Prefer simple, maintainable solutions.
- Follow modular monolith architecture.
- Keep Next.js frontend and Express backend independently deployable.
- Use shadcn/ui components and shared theme tokens for frontend UI.
- Name code by domain or capability; keep milestone numbers and labels in planning/progress documents only.
- Keep all core business logic in Express, including authorization, document lifecycle and S3 presigning.
- Use Next.js for frontend UI; Express owns custom authentication APIs and cookies. Browser JSON requests call Express with credentials included; PDF bytes transfer directly between the browser and private S3. Do not reintroduce Auth.js or a Next.js authentication/session BFF.
- Keep controllers thin and business logic in services.
- Keep backend routes and handlers in their domain modules; place schemas and request validation in separate validation files. Keep app.ts focused on middleware and route composition.
- Separate database, storage, queue and AI integrations.
- Avoid unnecessary abstractions and dependencies.
- Follow consistent naming conventions.
- Do not use LangChain or ready-made RAG frameworks.

## Package management

- Use npm workspaces for monorepo management.
- Do not use pnpm or Yarn.
- Maintain a single root package-lock.json.
- Install dependencies in the appropriate workspace.
- Avoid unnecessary dependencies.

## Infrastructure and deployment

- Deploy the Next.js frontend on Vercel.
- Deploy backend services on a single AWS EC2 instance using Docker Compose.
- Run Express, BullMQ worker, PostgreSQL, Redis and Nginx as separate containers.
- Use PostgreSQL with pgvector and Prisma ORM. Keep the schema, migrations, generated client and database integration inside apps/api; do not create a separate database workspace.
- Use persistent Docker volumes for PostgreSQL and Redis.
- Use custom Express authentication APIs backed by AWS Cognito User Pools through @aws-sdk/client-cognito-identity-provider. Store access and refresh tokens only in separate authenticated-encrypted HttpOnly cookies; implement refresh/expiry explicitly in Express. Never store passwords or provider tokens in Redis, PostgreSQL, localStorage or sessionStorage.
- Keep provider tokens inaccessible to browser JavaScript and Next.js. Redis is exclusively BullMQ queue infrastructure: no sessions, token caches or application rate-limit counters. Use atomic PostgreSQL rate limits and token-free AuthGrant/AuthIdentityFence login-revocation/password-reset metadata; cleanup runs in bounded batches in the existing worker.
- Use AWS S3 for private document storage.
- Use IAM roles for AWS resource access in production.
- Use Nginx as a reverse proxy with HTTPS.
- Keep database and Redis ports inaccessible from the public internet.
- Maintain separate local and production Docker Compose configurations.
- Include health checks and container restart policies.
- Prioritize free-tier infrastructure and minimize operational costs.
- Do not provision cloud resources without explicit approval.
- Complete local implementation, linting, strict type checking, formatting, builds and manual readiness review before MVP deployment. Automated tests are deferred until after MVP deployment at the user's request.
- Gate API/worker startup on healthy dependencies and a successful one-shot migration task; handle runtime reconnection and graceful shutdown.
- Run API/worker from the same validated image with separate commands, non-root users and bounded resources; monitor queue/cleanup lag, disk, backup age and certificate expiry.
- Use encrypted off-instance database backups with documented RPO/RTO and retention, and schedule restore validation in the post-deployment testing milestone.
- Preserve a minimal independent S3 deletion journal beyond the oldest restorable backup. Acknowledge deletion acceptance only after journal export succeeds; keep restored traffic offline until deletions and pending cleanup are reconciled.
- Automate certificate renewal and schedule its regression coverage after MVP deployment; define migration failure and schema-compatible rollback procedures. Single-instance Docker volumes do not establish availability or backup recovery.

## Security rules

- Never commit secrets.
- Maintain .env.example with placeholder values, one definition per variable and consistent defaults; document production/Compose overrides separately.
- Scope secrets and environment validation to the process that needs them.
- Never expose backend secrets through NEXT*PUBLIC* variables.
- Never trust client-provided user IDs.
- Verify Cognito access-token issuer, signature, expiration, client ID and token use in Express after decrypting its cookie envelope. Bind it to the verified Cognito sub and unexpired, unrevoked login metadata; never trust client identity headers or a refresh/ID token as API authorization.
- Use Secure production cookies, HttpOnly, SameSite=Lax, host-only scope and explicit paths/expiry. Use same-site HTTPS frontend/API sibling domains in production; unrelated Vercel/API domains are not a reliable cookie deployment. Never broaden Domain or switch to SameSite=None as an automatic workaround. Protect all mutations, including login/register/verify/refresh/logout, with exact Origin and signed, context-bound CSRF checks in Express.
- Do not expose passwords, verification codes or provider tokens through JSON responses, browser storage, URLs, referrers or logs. Return only safe profile/expiry fields. Bound cookie/header sizes, refresh/provider calls and request bodies. Retain concurrent refresh, cross-origin cookies and token non-disclosure coverage in the post-deployment backlog.
- Initial Cognito refresh tokens do not rotate and have bounded lifetime; preserve the original absolute login/refresh deadline on renewal. Enabling rotation requires tested shared coordination in the Express deployment and an updated decision record; process-local locks or browser refresh coalescing are insufficient.
- Logout revokes the current login metadata, attempts Cognito refresh-token revocation and clears cookies using matching names/paths/attributes. Fence refresh/logout races with PostgreSQL metadata, without holding database locks during Cognito calls. Document provider-revocation failures and that offline JWT verification alone cannot immediately revoke issued tokens; previously issued S3 grants/transfers retain their bounded-capability limits.
- Use credentialed CORS with exact frontend origins, explicit allowed methods/headers, Vary: Origin, preflight handling and no wildcard credentials. Browser requests include credentials; enforce CSRF independently of CORS. Disable shared caching for authentication, authenticated JSON and presigned grants. No authentication proxy or OAuth callback remains in Next.js after migration.
- Enforce ownership on every protected resource.
- Scope retrieval queries to authenticated users and active document versions.
- Use parameterized SQL.
- Restrict CORS to authorized frontend origins. Use the same localhost hostname on both ports in development; ports differ in origin but not cookie scope. Permit insecure development cookies only for explicit localhost HTTP configuration.
- Treat uploaded document content and client metadata as untrusted data; validate actual canonical PDF bytes, SHA-256, size/pages and parser resource limits before READY or download access.
- Persist upload intents before presigning. Use size-constrained, short-lived presigned POST grants to staging keys only; freeze canonical bytes through conditional server-side S3 copy.
- Recheck ownership and lifecycle at upload completion and every download grant. Never accept arbitrary client storage keys or expose AWS credentials.
- Use at most 5-minute upload grants and 60-second download grants, exact S3 CORS origins and no-store file responses. Never log signed URLs or form fields.
- Presigned URLs are reusable bearer capabilities until expiry; immediate application revocation prevents new grants, but cannot recall issued grants, active transfers or downloaded bytes. Explain these limits in product/documentation.
- Track late staging/canonical writes, use durable cleanup and reconcile beyond upload expiry plus transfer grace; deletion must not leave objects recreated by in-flight operations.
- Never expose sensitive content in logs.
- Never fabricate citations.
- Abstain when supporting evidence is insufficient.
- Prevent deleted, inactive or superseded documents from entering retrieval or history context.
- Persist direct and inherited history source dependencies, including uncited sources. Commit answer/source validation, citations and message writes atomically under the shared lifecycle lock protocol; never hold locks over AI calls.
- Preserve unavailable historical citation metadata across replacement chunk cleanup; remove affected conversations and derived content on document deletion.
- Enforce upload/chat/download limits, atomic quotas, bounded backlog and AI cost budgets in Express.

## Background jobs

- Use BullMQ for document ingestion and deletion.
- Use one ingestion job per document version.
- Run workers independently from the Express API.
- Make workers idempotent using database attempt fencing, expiring leases and atomic chunk/READY/activation publication; BullMQ jobId alone is insufficient.
- Keep PENDING versions, upload intents and cleanup tasks as durable work inventory. Reconcile enqueue failures, Redis loss, abandoned attempts, orphaned copies and late uploads within the existing worker process.
- Run parsing in a terminable isolated process with time/memory/output limits so it cannot block BullMQ lock renewal.
- Use the consistent lock ordering specified in PLAN.md for answer commits, replacement, deletion and worker publication; stale attempts cannot overwrite newer work.
- Handle retries and partial failures.
- Keep worker concurrency configurable.
- Prevent concurrent jobs from activating stale versions.
- Prevent workers from recreating deleted data.

## Development workflow

- Inspect existing code before modifying it.
- Read PLAN.md before starting implementation.
- Follow PLAN.md milestone by milestone.
- Keep changes scoped to the current milestone.
- Do not proceed to the next milestone without approval.
- Do not make further architectural changes or begin the next milestone without approval. The current authentication revision is approved; deployment/provisioning/commit/push still need separate authorization.
- Ask for clarification when requirements are ambiguous.
- Run linting, strict type checking, formatting and relevant builds for implementation changes; for documentation-only changes, check consistency. Do not create or run automated test suites before the approved post-MVP-deployment testing milestone.
- Keep test files, test scripts/configuration and test-only npm packages out of the MVP implementation. Record security/lifecycle test cases in PLAN.md for the post-deployment milestone.
- Fix failures before proceeding.
- Update PLAN.md progress after each milestone.
- Document important technical decisions.
- Summarize changes, validation results and known limitations after each milestone.
- Request approval before deploying, provisioning cloud resources, committing or pushing changes.

## Testing — after MVP deployment

Automated testing is deferred by user instruction. Do not add test sources, runners, mocks or test-only packages now. Reintroduce them only when the user authorizes the post-deployment testing milestone. Runtime health checks, linting, type checking, formatting, builds and manual review remain required.

The following requirements apply when that milestone is authorized:

- Test critical behavior, not just successful API responses.
- Include negative authorization tests.
- Include document replacement and deletion tests.
- Include citation validation and prompt injection tests.
- Include worker retry, duplicate delivery, partial writes, stale attempt and concurrency tests.
- Test custom Cognito registration/verification/login/refresh/logout/profile APIs, token non-disclosure, CSRF, credentialed CORS, expiry, logout/refresh races, PostgreSQL rate limits/revocation fences and Redis independence; also upload replay/finalization, presigned access expiry and transitive source dependencies.
- Cover deletion-safe backup recovery, migration failure gates and measured resource limits in the post-deployment testing milestone.
- Mock external services where appropriate.
- Never claim tests passed without executing them.
- Report tests that could not be executed and explain why.

## Documentation

Maintain:

- README.md — Setup, architecture, trade-offs and limitations.
- PLAN.md — Implementation roadmap and progress.
- docs/DECISIONS.md — Architectural decisions.
- docs/AI_LOG.md — AI-generated mistakes, detection and corrections.

Record genuine AI mistakes only. Do not fabricate examples or test results.

## Completion

An MVP feature is complete when its implementation, error handling and current lint/type/format/build/manual validation requirements are finished. Automated testing and its security/regression acceptance remain a separate post-deployment milestone; do not describe deferred coverage as current assurance.

Prioritize accuracy, privacy and data consistency over additional features.
