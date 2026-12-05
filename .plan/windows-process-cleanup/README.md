# windows-process-cleanup

**Plan name:** `windows-process-cleanup`
**Status:** `DONE`
**Created:** `2026-12-04` — Windows process hygiene and orphan-prevention audit
**Owner:** coding assistant
**Last updated:** `2026-12-04`

Hardened Windows child-process teardown in `src/claude-cli.ts` to resolve `System32\taskkill.exe` explicitly, keep children tracked until `"close"` (not `"exit"`) so `.cmd` wrapper descendants like `inert-mcp.mjs` stay eligible for tree-kill, and return/await `killProcessTree()` inside `ClaudeProcess.close()` and failed `create()` before removing temp directories. Verified with `npm run check && npm test` (`tsc --noEmit` 0 errors, 88/88 tests passed (+1 regression test)) and released as `v0.1.5` (from `0.1.4`).

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-04 — created `ACTIVE` and closed `DONE` as `v0.1.5` after full verification
