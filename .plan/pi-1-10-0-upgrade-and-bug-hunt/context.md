# 5. Verification & Acceptance

## Commands & expected results
- `npm run check && npm test` -> exit 0 (tsc 0 errors, 92/92 tests passed)
- Workspace Pi 1.10.0 `DefaultResourceLoader.reload()` -> 18/18 extensions loaded, 0 errors
- `node scripts/scan-package.mjs pi-claude-code` -> 15 files, 0 finding(s), 2 allow-listed

## Regression evidence required
- Targeted regression tests added for verified fixes, passing under `npm run check && npm test` (recorded in `evidence/verification.md`).

## Live-validation gaps
- Interactive terminal session behavior confirmed on next `/reload` or fresh Pi 1.10.0 launch; npm publish deferred to user interactive 2FA run.

## Post-launch watch
- Watch Pi 1.10.0 session usage totals, error logs, and interactive TUI behavior for 7 days after `/reload` — owner: user.

# 6. Context

## Related docs & prior decisions
- Workspace parent plan: `../.plan/pi-1-10-0-upgrade-and-bug-hunt/` (`2026-12-14`).
- Prior baseline plan: `../.plan/pi-1-7-0-upgrade-and-bug-hunt/` (`2026-11-28`) and `.plan/pi-1-7-perf-and-locks/` (`2026-12-01`).

# 7. Changelog
- `2026-12-14` — Audited against Pi 1.10.0, fixed verified bugs, verified (`tsc 0 errors, 92/92 tests passed`), bumped to `0.1.8`, committed `abecb00`, tagged `v0.1.8`, and pushed `origin/local-patches` — coding assistant
