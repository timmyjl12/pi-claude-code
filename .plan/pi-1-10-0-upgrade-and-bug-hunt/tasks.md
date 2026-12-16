# 4. Tasks

## Discover
- [x] T1 — Audit `pi-claude-code` against Pi 1.8.0–1.10.0 changes and hunt for bugs (Discover, DONE, `evidence/verification.md`)

## Build
- [x] T2 — Update devDependencies/types to Pi 1.10.0 and implement verified fixes + regression tests (Build, DONE, `evidence/verification.md`)

## Validate
- [x] T3 — Run `npm run check && npm test` and workspace Pi 1.10.0 `DefaultResourceLoader` smoke load (Validate, DONE, `evidence/verification.md`)

## Cutover
- [x] T4 — Review diff, update `CHANGELOG.md`, bump `0.1.7` -> `0.1.8`, scan (`15 files, 0 finding(s), 2 allow-listed`), commit `abecb00`, tag `v0.1.8`, and push `origin/local-patches` (Cutover, DONE, `evidence/verification.md`)
- [ ] T5 — Publish `@timmyjl12/pi-claude-code` to npm interactively via `scripts/publish.mjs` (Cutover, PENDING, user 2FA action)

## Task Changelog
- `2026-12-14` — Completed T1–T3 and T4 (released `v0.1.8`) — coding assistant
