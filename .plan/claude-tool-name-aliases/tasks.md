# 4. Tasks

## Discover
- [x] T1 — Locate the error, attribute session failures per provider, verify root cause (Discover, DONE, problem.md)

## Build
- [x] T2 — Implement deterministic tool-name aliases and reverse mapping + regression tests (Build, DONE, `evidence/V1-check-and-test.txt`)

## Validate
- [x] T3 — `npm run check && npm test` (Validate, DONE, `evidence/V1-check-and-test.txt`)
- [x] T4 — Independent code review (Validate, DONE, `evidence/review-2026-12-16.md`)
- [x] T5 — Live Claude Code probe: 55-char pass-through and 59-char alias round-trip (Validate, DONE, `evidence/V2-live-probe.txt`)

## Cutover
- [x] T6 — Bump `0.1.9` -> `0.1.10`, commit, tag `v0.1.10`, push `origin/local-patches` (Cutover, DONE, git log)
- [ ] T7 — Publish `@timmyjl12/pi-claude-code` to npm via `scripts/publish.mjs` (Cutover, PENDING, user 2FA action)

## Task Changelog
- `2026-12-16` — T1–T6 completed — coding assistant
