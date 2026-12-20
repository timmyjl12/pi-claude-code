# 5. Verification & Acceptance

## Commands & expected results
- `npm run check && npm test` -> exit 0 (tsc 0, 87/87 tests passed (+6 regression tests))

## Regression evidence required
- New regression tests added for every critical/high fix in `pi-claude-code`, verified passing in `evidence/verification.md`.

## Live-validation gaps
- Interactive terminal visual fidelity verified via offline 18-package Pi 1.7.0 RPC smoke test; final interactive TUI feel confirmed on next `/reload`.

## Post-launch watch
- Watch Pi startup latency, live CPU, and lock/error logs for 7 days after `/reload` — owner: user.

# 6. Context

## Related docs & prior decisions
- Workspace parent plan: `pi-extensions-perf-and-locks` (`2026-12-01`).
- Pi 1.7.0 official docs: `extensions.md`, `tui.md`, `windows.md`.

# 7. Changelog
- `2026-12-01` — Audited, fixed, verified (tsc 0, 87/87 tests passed (+6 regression tests)), bumped to `v0.1.4`, tagged, and pushed — coding assistant
