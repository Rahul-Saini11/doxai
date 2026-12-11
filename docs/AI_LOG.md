# AI development log

Record only observed AI mistakes, how they were detected and their corrections. Do not invent incidents or claim checks that were not executed.

## Documentation tooling

- An initial documentation-edit command invoked `python`, which is not installed on this machine. The shell reported `command not found`; the command was rerun successfully with `python3`. No project file was changed by the failed invocation.

## Phase 1 — Environment validation

- URL refinements constructed `new URL` even after the base Zod URL check failed. Negative configuration tests exposed raw `Invalid URL` errors instead of the sanitized application error. Added `URL.canParse` guards before URL construction; the environment tests then passed.
- A Next.js development command initially used Node's `--env-file-if-exists` flag. Container startup showed Next forwarding that flag through `NODE_OPTIONS`, where Node rejects it. Replaced it with the standard Next CLI and an explicitly supplied server-only `API_URL`; the web no longer loads the root secret-bearing env file.
- The real-service integration suite was initially invoked before Compose had finished building/starting dependencies. Its setup hook failed on Redis connectivity. Reran only after infrastructure/migration health was confirmed; both integration tests passed.
