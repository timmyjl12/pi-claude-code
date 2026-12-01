# pi-1-7-perf-and-locks

**Plan name:** `pi-1-7-perf-and-locks`
**Status:** `DONE`
**Created:** `2026-12-01` — workspace performance, lock, and Pi 1.7.0 audit
**Owner:** coding assistant
**Last updated:** `2026-12-01`

Replaced blocking startup claude auth status and refresh spawns with process-free availability checks and stored-catalog refreshModels, added session_shutdown and Windows exit cleanup, fixed TurnRelay timeout and writeFrame hangs, and wired Pi 1.7.0 stream hooks. Verified with `npm run check && npm test` (tsc 0, 87/87 tests passed (+6 regression tests)) and released as `v0.1.4` (from `0.1.3`).

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-01 — created `ACTIVE` and closed `DONE` as `v0.1.4` after full verification
