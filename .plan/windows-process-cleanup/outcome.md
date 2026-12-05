# 10. Outcome

### T1–T4 — Windows process-tree teardown hardening (`v0.1.5`)
Updated `src/claude-cli.ts` to resolve `System32\taskkill.exe`, untrack children on `"close"`/`"error"`, return an awaitable Promise from `killProcessTree()`, and await teardown inside `ClaudeProcess.close()` and failed `create()` before removing temp directories. Verified cleanly after bumping `0.1.4` -> `0.1.5`: `npm run check && npm test` exited 0 (`tsc --noEmit` 0 errors, 88/88 tests passed in 84.8s). Committed, tagged `v0.1.5`, and pushed to `origin/local-patches`.
_Captured: `2026-12-04` · verification: `evidence/verification.md`_
