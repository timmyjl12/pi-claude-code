# 10. Outcome

### T1–T4 — Pi 1.10.0 upgrade, bug fixes, and `v0.1.8` release
Upgraded dev dependencies to Pi 1.10.0, fixed missed child exit / 20 s hang in `discoverClaudeModels` and `childExit`, and awaited Windows tree-kill teardown in `closeClaudeProcesses()`. Verified with `npm run check && npm test` (tsc 0 errors, 92/92 tests passed), tarball scan (`15 files, 0 finding(s), 2 allow-listed`), and fresh Pi 1.10.0 `DefaultResourceLoader` (18/18 loaded, 0 errors). Bumped `0.1.7` -> `0.1.8`, committed `abecb00`, created annotated tag `v0.1.8`, and pushed to `origin/local-patches`. npm publish (`T5`) remains pending user interactive run.
_Captured: `2026-12-14` · verification: `evidence/verification.md`_
