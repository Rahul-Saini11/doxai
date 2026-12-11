# Project Instructions

## Project

DoxAI — Chat With Your Documents.

Use PLAN.md as the implementation roadmap and source of truth for project requirements.

## Engineering principles

- Use TypeScript throughout.
- Enable strict TypeScript checking.
- Avoid `any` unless explicitly justified.
- Prefer simple, maintainable solutions.
- Follow modular monolith architecture.
- Keep Next.js frontend and Express backend independently deployable.
- Keep all core business logic in Express, including authorization, document lifecycle and S3 presigning.
- Use Next.js as a thin Auth.js session/BFF layer for bounded JSON requests; transfer PDF bytes directly between the browser and private S3.
- Keep controllers thin and business logic in services.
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
- Use PostgreSQL with pgvector and Prisma ORM.
- Use persistent Docker volumes for PostgreSQL and Redis.
- Use Auth.js with AWS Cognito, encrypted HttpOnly JWT session cookies and explicitly implemented server-side token refresh.
- Keep Cognito provider tokens inaccessible to browser JavaScript; forward access tokens only from Next.js server routes to Express.
- Use AWS S3 for private document storage.
- Use IAM roles for AWS resource access in production.
- Use Nginx as a reverse proxy with HTTPS.
- Keep database and Redis ports inaccessible from the public internet.
- Maintain separate local and production Docker Compose configurations.
- Include health checks and container restart policies.
- Prioritize free-tier infrastructure and minimize operational costs.
- Do not provision cloud resources without explicit approval.
- Complete local development and testing before production deployment.
- Gate API/worker startup on healthy dependencies and a successful one-shot migration task; handle runtime reconnection and graceful shutdown.
- Run API/worker from the same tested image with separate commands, non-root users and bounded resources; monitor queue/cleanup lag, disk, backup age and certificate expiry.
- Use encrypted off-instance database backups with documented RPO/RTO and retention, and test restore before production acceptance.
- Preserve a minimal independent S3 deletion journal beyond the oldest restorable backup. Acknowledge deletion acceptance only after journal export succeeds; keep restored traffic offline until deletions and pending cleanup are reconciled.
- Automate and test certificate renewal; define migration failure and schema-compatible rollback procedures. Single-instance Docker volumes do not establish availability or backup recovery.

## Security rules

- Never commit secrets.
- Maintain .env.example with placeholder values, one definition per variable and consistent defaults; document production/Compose overrides separately.
- Scope secrets and environment validation to the process that needs them.
- Never expose backend secrets through NEXT*PUBLIC* variables.
- Never trust client-provided user IDs.
- Verify Cognito access tokens in Express; never accept an Auth.js session JWE or client identity headers as an API access token.
- Use Secure production cookies, HttpOnly, SameSite=Lax and host-only scope. Protect every cookie-authenticated mutation with origin/CSRF checks.
- Do not expose tokens through session callbacks, browser storage, URLs or logs. Implement refresh expiry/failure handling and cookie persistence explicitly; test concurrent refresh and cookie/header size.
- Initial Cognito refresh tokens do not rotate and have bounded lifetime. Enabling rotation requires tested coordination across Vercel instances and an updated decision record; process-local locks are insufficient.
- Logout clears session cookies and attempts provider revocation; document that offline JWT verification cannot immediately revoke already issued access tokens.
- Restrict the BFF to allowlisted upstream paths, strip browser identity headers and disable shared caching for authenticated responses.
- Enforce ownership on every protected resource.
- Scope retrieval queries to authenticated users and active document versions.
- Use parameterized SQL.
- Restrict CORS to authorized frontend origins.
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
- Do not modify architectural decisions without approval.
- Ask for clarification when requirements are ambiguous.
- Run linting, type checking and relevant tests for implementation changes; for documentation-only changes, run document consistency checks and report runtime checks as not applicable.
- Add security/lifecycle tests in the phase introducing the behavior; do not defer them all to the final testing phase.
- Fix failures before proceeding.
- Update PLAN.md progress after each milestone.
- Document important technical decisions.
- Summarize changes, validation results and known limitations after each milestone.
- Request approval before deploying, provisioning cloud resources, committing or pushing changes.

## Testing

- Test critical behavior, not just successful API responses.
- Include negative authorization tests.
- Include document replacement and deletion tests.
- Include citation validation and prompt injection tests.
- Include worker retry, duplicate delivery, partial writes, stale attempt and concurrency tests.
- Test Auth.js refresh/logout/token non-disclosure, CSRF, upload replay/finalization, presigned access expiry and transitive source dependencies.
- Test deletion-safe backup recovery, migration failure gates and measured resource limits before production acceptance.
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

A feature is complete only when its implementation, validation, error handling and relevant tests are finished.

Prioritize accuracy, privacy and data consistency over additional features.
