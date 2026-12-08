# 4. Tasks

## Discover
- [x] T1 — Audit `src/index.ts` for `PI_SUBAGENT_CHILD` isolation and baseline `npm run check && npm test` (Discover, DONE, `evidence/verification.md`)

## Build
- [x] T2 — Add `PI_SUBAGENT_CHILD === "1"` guard in `src/index.ts` and regression test in `tests/perf-and-locks.test.ts` (Build, DONE, `evidence/verification.md`)

## Validate
- [x] T3 — Bump `0.1.6` -> `0.1.7` and run full `npm run check && npm test` (Validate, DONE, `evidence/verification.md`)

## Cutover
- [x] T4 — Write `.plan/subagent-provider-isolation/`, commit, tag `v0.1.7`, and push to `origin/local-patches` (Cutover, DONE, `evidence/verification.md`)

## Task Changelog
- `2026-12-08` — Completed T1–T4 and released `v0.1.7` — coding assistant
