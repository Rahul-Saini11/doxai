# AI development corrections

Observed mistakes only: detection → correction. Historical test results describe earlier runs, not current coverage. Superseded Auth.js incidents remain historical.

## Environment and tooling

- Used unavailable `python`; shell rejected it before edits → reran with `python3`.
- Constructed `new URL` after invalid Zod URL input → negative checks exposed raw exceptions; added `URL.canParse` guards and retained sanitized errors.
- Passed Node env-file flags through Next.js, which rejected them in `NODE_OPTIONS` → used the normal CLI with process-specific environment allowlists.
- Started integration checks before Compose dependencies were ready → Redis setup failed; reran after health/migration gates passed.
- Added a Prisma Effect override without updating the resolved lockfile → dependency inspection/audit found the old release; updated the lockfile and verified generation/migrations/audit.
- Reused a heredoc delimiter inside an embedded shell command → parse failed before writes; used distinct delimiters and checked the actual container command.
- Removed Next routes while generated types still referenced them → type checking failed; regenerated build output. An obsolete development CSS cache was separately cleared after stopping its launcher; no dependency downgrade was needed.

## Authentication and quotas

- Historical Auth.js tests treated CSRF/callback cookies as session chunks → decoding/clear assertions failed; filtered actual session chunks before decoding.
- Historical redirect callback allowed logout destinations during sign-in → restricted provider logout redirects to explicit sign-out and reset sign-in destinations. Auth.js is now removed.
- Allowed remote HTTP API forwarding → review found potential plaintext token transport; required production HTTPS.
- Mapped every JWT verifier failure to 401 → separated invalid credentials from verifier/JWKS outages, retaining fail-closed 503 behavior.
- API development inherited the whole root environment → replaced it with an explicit backend allowlist.
- Excluded expired FINALIZING intents from quota → review found they could still publish; retain their reservation until recovery resolves it.
- Built against a local HTTP origin while production requires HTTPS → supplied an explicit HTTPS build origin without weakening validation.
- Rotated the shared CSRF cookie on every bootstrap → concurrent upload checks reproduced rejection; reuse valid bound cookies, coalesce issuance and retry only pre-mutation CSRF rejection once.
- BullMQ readiness could wait indefinitely on an unavailable initial connection → isolated checks exposed the hang; added connection-state/deadline checks. TypeScript also caught the helper initially inserted in the wrong function. Rebuilt checks returned prompt 503 while auth stayed responsive.

## PDF processing and workers

- Called `PDFDocumentProxy.destroy()` in parser/viewer drafts despite the pinned API → strict types rejected it; destroy the owned loading task instead.
- Used `toSorted` outside the configured ES2022 definitions → strict types rejected it; copy and sort instead.
- Prisma emitted JavaScript with `.ts` imports → compiled Linux worker health failed; set generated extensions explicitly and validate emitted-code startup.
- Left CPU-heavy tokenization on the worker event loop → repeated-character input blocked heartbeats; moved tokenization/chunking into the bounded child. Manual timeout/heartbeat checks passed.
- Inserted spaces at PDF font boundaries → extraction split words/numbers; derive spacing from coordinates/explicit whitespace and verify styled fragments.
- Allowed overlap beyond the effective chunk window → reported config produced CHUNK_LIMIT; share the splitter-window validation with the child.
- Updated health only after potentially long reconciliation → slow cleanup could cause false failure; renew health independently and await both tasks on shutdown.

## RAG and frontend state

- Citation normalization could merge an uncited following sentence → preserve boundaries, reject unmatched markers and check normalized quote bounds; manual invalid examples were rejected.
- Counted generation capacity only through live conversations → deletion could release a running provider slot; use independent expiring capacity leases released during request cleanup.
- Chat refresh lost the oldest pagination cursor and retained stale history/source panels → preserve the cursor and replace visible history/clear sources on lifecycle changes. Automated race/pagination coverage remains pending.

## Structured citations misclassified as insufficient evidence

**Observed, 12 December 2026:** answerable employee-handbook questions returned INSUFFICIENT_EVIDENCE. Canonical bytes/chunks were intact; keyword retrieval found page 1. Four replayed generations omitted required inline markers, and one also failed quote matching. Validation correctly rejected them, but exhausted generation retries were mislabeled as missing evidence.

**Correction:** request bounded segments with explicit source IDs and exact quotes; construct sentence-level markers in Express. Retain source/quote/coverage/size/lifecycle checks and retry once with sanitized specific feedback. Exhausted invalid output returns `502 GENERATION_VALIDATION_FAILED`; only empty context or valid abstention returns INSUFFICIENT_EVIDENCE. Explicit terminal retry uses a new request ID; ambiguous network retry preserves idempotency. Retrieval thresholds remain unchanged.

**Executed evidence:** 24 user-authorized Node/tsx regressions, static checks and builds passed. Both original questions passed read-only real-provider replay with exact page-1 citations and server-built markers. Each had one keyword candidate and zero semantic candidates at the unchanged 0.65 cutoff. No diagnostic answers were saved. These runs establish reference checks for those cases, not general semantic or security assurance.

## Deployment configuration

- Migration bootstrap omitted database CREATE for the migration role → fresh-volume startup failed and gated API/worker correctly; granted it only to the migration role and repeated isolated startup successfully. Runtime restrictions and applied SQL history were retained.
- CI used format-invalid Cognito/bucket placeholders → exact workflow reproduction exposed validation errors after GitHub's Compose failure. Used valid inert identifiers, ephemeral local credentials and bounded failure diagnostics. Fresh isolated Compose, builds/static checks and the existing 24 regressions passed locally; no hosted rerun was claimed at correction time.
- Nginx-generated errors lacked no-store through the Next rewrite → manual 404 check caught it; enforced no-store/CDN headers in Nginx, hid duplicate upstream headers and verified disposable-container error responses.
- **Observed, 17 December 2026:** successful production login returned Nginx 502 because encrypted Set-Cookie headers exceeded the default upstream buffer. Anonymous/local checks had not exercised real provider cookie sizes. `crit` logging also hid the upstream error until diagnostic logging was changed. User confirmed `upstream sent too big header`, applied 16k response buffers on EC2 and confirmed login worked. **Repository correction remains pending:** preserve that buffer configuration on the next approved deployment-config change. Authenticated header-size regression coverage remains in PLAN.md.
