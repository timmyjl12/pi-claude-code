# subagent-provider-isolation

**Plan name:** `subagent-provider-isolation`
**Status:** `DONE`
**Created:** `2026-12-08` — cross-bridge subagent child-session isolation audit
**Owner:** coding assistant
**Last updated:** `2026-12-08`

Guarded `claudeCodeExtension` (`src/index.ts`) with a once-per-factory `process.env.PI_SUBAGENT_CHILD === "1"` early return so in-process subagent child sessions inherit the parent process `claude-code` provider through the shared `ModelRuntime` instead of overwriting it and closing warm parent Claude processes when the child is evicted (`session_shutdown`). Added a regression test in `tests/perf-and-locks.test.ts`, verified with `npm run check && npm test` (`tsc --noEmit` 0 errors, 91/91 tests passed), and released as `v0.1.7` (from `0.1.6`).

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-08 — created `ACTIVE` and closed `DONE` as `v0.1.7` after full verification and user-approved commit, tag, and push
