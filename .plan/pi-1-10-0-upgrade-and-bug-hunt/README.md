# pi-1-10-0-upgrade-and-bug-hunt

**Plan name:** `pi-1-10-0-upgrade-and-bug-hunt`
**Status:** `DONE`
**Created:** `2026-12-14` — Pi 1.10.0 extension upgrade and bug hunt
**Owner:** coding assistant
**Last updated:** `2026-12-14`

Upgraded dev dependencies to Pi 1.10.0, fixed missed child exit / 20 s hang in `discoverClaudeModels` and `childExit`, and awaited Windows tree-kill teardown in `closeClaudeProcesses()`. Verified with `npm run check && npm test` (tsc 0 errors, 92/92 tests passed) and workspace Pi 1.10.0 `DefaultResourceLoader` smoke load (18/18 loaded, 0 errors). Released as `v0.1.8` (from `0.1.7`) (`abecb00` on `local-patches`, tag `v0.1.8`).

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-14 — created `ACTIVE`, audited against Pi 1.8.0–1.10.0, implemented fixes & regression tests
- 2026-12-14 — closed `DONE`: bumped `0.1.7` -> `0.1.8`, scanned (`15 files, 0 finding(s), 2 allow-listed`), committed `abecb00`, tagged `v0.1.8`, pushed `origin/local-patches`
