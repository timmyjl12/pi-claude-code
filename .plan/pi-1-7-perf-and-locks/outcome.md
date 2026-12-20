# 10. Outcome

### T1–T4 — Pi 1.7.0 performance, lock, and lifecycle fixes (`v0.1.4`)
Replaced blocking startup claude auth status and refresh spawns with process-free availability checks and stored-catalog refreshModels, added session_shutdown and Windows exit cleanup, fixed TurnRelay timeout and writeFrame hangs, and wired Pi 1.7.0 stream hooks. Verification passed cleanly: `npm run check && npm test` (tsc 0, 87/87 tests passed (+6 regression tests)). Bumped `0.1.3` -> `0.1.4`, updated release records, committed, tagged `v0.1.4`, and pushed to `origin/local-patches`.
_Captured: `2026-12-01` · verification: `evidence/verification.md`_
