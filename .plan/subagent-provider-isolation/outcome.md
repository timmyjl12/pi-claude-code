# 10. Outcome

### T1–T4 — Subagent child isolation (`v0.1.7`)
Added the once-per-factory `process.env.PI_SUBAGENT_CHILD === "1"` guard at the entry of `claudeCodeExtension` (`src/index.ts`) and a regression test in `tests/perf-and-locks.test.ts`. Bumped `package.json` and `package-lock.json` from `0.1.6` to `0.1.7`. Full verification passed (`npm run check` exit 0, `npm test` 91/91 passed in 85.9s, `git diff --check` exit 0). Committed, tagged `v0.1.7`, and pushed to `origin/local-patches`.
_Captured: `2026-12-08` · verification: `evidence/verification.md`_
