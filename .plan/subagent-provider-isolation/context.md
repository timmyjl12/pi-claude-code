# 5. Verification & Acceptance

## Commands & expected results
- `npm run check && npm test` -> exit 0 (`tsc --noEmit` 0 errors, 91/91 tests passed including `skips provider, command, and shutdown registration inside a subagent child (PI_SUBAGENT_CHILD=1)`).
- `git diff --check` -> exit 0.

## Regression evidence required
- `tests/perf-and-locks.test.ts` confirms child loads register nothing while parent sessions remain unaffected.

## Live-validation gaps
- Live 10-minute subagent eviction wait against real Claude CLI is covered by deterministic lifecycle unit tests plus the parent `pi-agy-bridge` trace evidence.

## Post-launch watch
- Watch for unexpected warm Claude process teardown during subagent runs over 7 days — owner: user.

# 6. Context

## Related docs & prior decisions
- Coordinated cross-extension plan: `../pi-agy-bridge/.plan/subagent-provider-isolation-and-grammar-replay/`
- Shared contract: `../INTEGRATION.md:35-36`
- Prior plan: `.plan/windows-process-cleanup/` (`v0.1.5`)

# 7. Changelog
- `2026-12-08` — Added `PI_SUBAGENT_CHILD` guard and regression test, verified (`tsc` 0, 91/91 tests), bumped to `v0.1.7`, committed, tagged, and pushed to `origin/local-patches` — coding assistant
