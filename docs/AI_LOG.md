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
