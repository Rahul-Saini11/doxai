# AI development log

Record only observed AI mistakes, how they were detected and their corrections. Do not invent incidents or claim checks that were not executed.

## Documentation tooling

- An initial documentation-edit command invoked `python`, which is not installed on this machine. The shell reported `command not found`; the command was rerun successfully with `python3`. No project file was changed by the failed invocation.

## Phase 1 — Environment validation

- URL refinements constructed `new URL` even after the base Zod URL check failed. Negative configuration tests exposed raw `Invalid URL` errors instead of the sanitized application error. Added `URL.canParse` guards before URL construction; the environment tests then passed.
- A Next.js development command initially used Node's `--env-file-if-exists` flag. Container startup showed Next forwarding that flag through `NODE_OPTIONS`, where Node rejects it. Replaced it with the standard Next CLI and an explicitly supplied server-only `API_URL`; the web no longer loads the root secret-bearing env file.
- The real-service integration suite was initially invoked before Compose had finished building/starting dependencies. Its setup hook failed on Redis connectivity. Reran only after infrastructure/migration health was confirmed; both integration tests passed.

## Phase 2 — Observed corrections

- Initial cookie-refresh tests treated every Auth.js Set-Cookie header as a session cookie. Auth.js also emits CSRF/callback cookies, which caused an invalid JWE decode and a false cookie-clear failure. Corrected the tests to filter and assemble only session-token chunks; real handler assertions then passed.
- The first quota calculation excluded all intents after grant expiry, including FINALIZING work that could still publish a document. Code review exposed a potential quota race. Count FINALIZING reservations until recovery resolves them and add a regression test for an expired grant with a live finalizer.
- The first production build used the development HTTP origin and was rejected by the HTTPS authentication validator. Build validation now passes an explicit HTTPS origin; the production security check was retained.

- Adding a Prisma transitive dependency override did not initially update the already locked Effect version. `npm ls` and `npm audit` showed the old vulnerable dependency still resolved. Ran a targeted dependency update, verified generation/migrations, and reran the audit, which reported zero vulnerabilities.

## Authentication review corrections

- Review found production API configuration allowed remote HTTP, potentially forwarding access tokens without TLS. Require HTTPS outside exact loopback hosts.
- The shared Auth.js redirect callback allowed the Cognito logout URL during sign-in; a retained callback cookie could send a new login back to logout. Restrict that destination to sign-out POSTs and reset sign-in destinations.
- The API mapped all verifier failures to 401, including unavailable JWKS infrastructure. Distinguish recognized invalid tokens from verification outages, returning sanitized 503 for outages while denying access.
- The API development command loaded the whole root environment, including frontend authentication secrets. Replace it with an explicit backend environment allowlist in a development launcher.

## Ingestion implementation corrections

- The first PDF.js integration called `destroy()` on the document proxy, which the installed PDF.js version does not expose. Strict TypeScript caught it. Save the page count and destroy the loading task instead; the manual extraction walkthrough then preserved both pages and labeled table rows.
- The initial embedding sorter used `toSorted`, outside the configured ES2022 library definitions. Strict TypeScript rejected it; copy and sort the response array instead.
- A compiled Docker worker health command exposed Prisma imports ending in `.ts` inside emitted JavaScript. The earlier source-based worker health check did not detect this. Set the generator's import/file extensions explicitly, compile the backend during the Docker build, and run the actual worker and its health command from emitted JavaScript. Do not rely on TypeScript compilation alone as startup evidence.

## Five ingestion review findings

- Tokenization still ran on the worker event loop after isolated PDF extraction. Review measured quadratic blocking on repeated-character input. Move it into the bounded child; a manual CPU-heavy PDF now times out while the parent heartbeat continues.
- Every CSRF request rotated the shared cookie, invalidating in-flight uploads. Manual requests reproduced the mismatch. Reuse valid cookies, coalesce issuance and refresh the token for each mutation with a bounded CSRF-only retry.
- PDF text reconstruction inserted spaces at font changes, turning “Employees” into “Employ ees”. Use actual spacing; manual extraction now preserves the word and split number “20”.
- Overlap validation allowed values larger than the effective chunk window. The reported configuration produced CHUNK_LIMIT; validate against the shared window reserve and reject that configuration before processing.
- Worker health was updated only after reconciliation, although cleanup could outlast the health TTL. Separate dependency health renewal from the sweep and track both promises during shutdown.

## RAG implementation corrections

- Initial citation-marker normalization could consume the space after a marker and merge a following uncited sentence into the cited sentence. Review caught the boundary problem; preserve a separator and manually confirm that an uncited following sentence is rejected. Quote normalization is also checked against the final length bounds, and unmatched source-marker prefixes are rejected before persistence.

- Review found that counting only live conversation leases could release capacity when a conversation was deleted during generation. Track capacity in an independent expiring WorkerLease and release it in request cleanup, preserving the global/per-user bound until the provider request finishes.

## Frontend refresh and version-access corrections

During manual implementation review, the chat refresh logic reused the latest page's cursor after all older pages were loaded, and merged older loaded messages without refreshing their lifecycle state when documents changed. Corrected it to retain the oldest pagination cursor and replace visible history/clear the source panel on document lifecycle changes. These corrections were reviewed and checked with lint/types/build; authenticated replacement/pagination regression coverage remains deferred.

The first web viewer draft assumed `PDFDocumentProxy.destroy()` existed based on an older PDF.js API. The pinned version's strict type check rejected that call. Updated cleanup to use the owned loading task's `destroy()` method after inspecting the installed definitions. The initial compile failure was fixed; a real S3/PDF viewer run is still unverified.

## Custom authentication migration corrections

- Replacing the old bounded Redis readiness ping with BullMQ getJobCounts initially allowed an unavailable initial connection to wait indefinitely. A manual isolated API run kept CSRF/profile responsive but the readiness request timed out. Added a readiness helper that checks the BullMQ-owned connection/client status and bounds the job-count probe. The helper was initially placed in the connection-options function by an overly broad edit; TypeScript caught the undefined queue/missing probe. Moved it to the queue factory, rebuilt successfully, then repeated the manual check: normal readiness returned 200; isolated queue-down readiness returned 503 promptly while auth endpoints still responded.
- Removing Next authentication routes left ignored generated route types referencing deleted modules; the first strict type check failed on those stale files. Regenerated route/build output and reran the checks successfully. A cached development CSS worker also retained an older Node ES-module error; stopped the local development launcher, cleared only its generated .next/dev cache and restarted with pinned Node 22.22.0. The custom forms then rendered in the browser. No dependency downgrade or source workaround was introduced for that cache issue.

## Structured generation omitted inline citations

Observed issue (12 December 2026): questions answerable from the uploaded employee handbook returned INSUFFICIENT_EVIDENCE.

Detection and root cause: canonical PDF size/SHA-256 and re-extracted chunks matched storage. The active READY version had three page-level chunks with 1,536-dimensional embeddings. Both questions retrieved page 1 through keyword search. Four generation attempts returned ANSWERED JSON without inline source markers; three included exact matching source quotes and one also failed quote matching. The provider schema accepted an arbitrary answer string and relied on prompt instructions for marker formatting. Citation validation correctly rejected the output, but exhausted retries were converted into the same abstention used for genuinely missing evidence. The problem was generation-contract compliance and error classification, not missing PDF text or a reason to loosen retrieval thresholds.

Correction: request bounded structured segments with explicit source IDs and exact supporting quotes, constrain source IDs to supplied context, and construct inline citation markers in Express for every sentence/line. Retain final quote/source/marker/size checks and atomic lifecycle validation. Retry once with specific sanitized failure feedback, including structural paths and quote-source failures. Exhausted invalid output now raises GENERATION_VALIDATION_FAILED (502), recorded as FAILED with its error code; valid abstentions and empty context retain INSUFFICIENT_EVIDENCE. The frontend distinguishes this failure and explicit retry uses a fresh request ID; ambiguous network retries preserve idempotency.

Verification: all 24 user-authorized focused regressions passed using the built-in Node runner and existing tsx, with no new dependencies. Lint, strict TypeScript, formatting, API/frontend production builds and local readiness passed. Read-only replay of both original handbook questions through the live configured OpenAI pipeline returned ANSWERED with one exact-match citation from page 1 and three server-built markers each, passing final validation. Retrieval stayed at zero semantic candidates and one keyword candidate for each question with the unchanged 0.65 distance cutoff. Existing saved answers were not rewritten; no diagnostic answers were saved and no document text, prompts or credentials were logged. These results verify the corrected pipeline and reference integrity, not full semantic correctness, authenticated browser acceptance or deferred security/concurrency coverage. Original rejected provider outputs were not retained; the diagnosis came from replay.

## Deployment-file validation corrections

- The first database-role bootstrap draft granted the migration role ownership of the public schema but omitted database CREATE. An isolated fresh-volume startup failed with PostgreSQL permission denied for database doxai when applying the existing foundation migration; the dependency gate correctly kept API/worker from starting. Added database CREATE only to the migration role and repeated startup on fresh disposable data. All four migrations applied, runtime remained unable to create database schemas or access migration history, and API/worker health passed. No existing migration SQL or application logic was altered.
- A configuration-edit command used the same heredoc delimiter for its outer Node invocation and an embedded shell command, causing a shell parse error before any write. Changed the outer delimiter, then checked the resulting migration command through successful container execution.

## CI placeholder configuration prevented API startup

GitHub Actions run 48977536956 passed install, lint/types/format, the 24 focused regressions, audit and production builds, then failed the Compose step because the API was unhealthy. Local reproduction of the workflow-generated environment exposed the original sanitized validation error: COGNITO_USER_POOL_ID and AWS_S3_BUCKET. The example pool suffix REPLACE_ME contained an underscore not permitted by the pool-ID schema, and the uppercase bucket placeholder violated S3 bucket-name validation. Earlier readiness verification used separate valid synthetic identifiers, so it did not exercise the exact CI template seed.

Changed the local example to format-valid inert identifiers without weakening validators. CI now explicitly overrides cloud identifiers, provider secrets, static AWS credentials and the OpenAI key with inert/empty placeholders, and generates ephemeral database/cookie/CSRF credentials. Failure diagnostics now include bounded API/worker/migration logs instead of status alone. The active developer environment and pre-existing package edit were preserved. No application logic, deployment files, cloud resources or new test suite were changed.

Validation of the CI correction: the exact updated seed script, full fresh-volume Compose build/start/wait, API/frontend readiness, root static checks, both production builds and all 24 existing focused regressions passed locally. No hosted rerun is claimed before the correction is pushed.

## Proxy error responses initially lacked no-store

During manual same-origin proxy validation, a Nginx-generated /api/v1/ready 404 reached the production Next rewrite without Cache-Control, despite the Next route header configuration. Express responses already carried no-store. Corrected Nginx to enforce private,no-store plus CDN no-store on all TLS responses and hide duplicate upstream cache headers. Recreated the disposable Nginx container and verified both the 404 and CSRF rejection responses carried private,no-store. No authentication, retrieval or cookie validation was relaxed.
