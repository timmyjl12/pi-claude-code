# 5. Verification & Acceptance

## Commands & expected results
- `npm run check && npm test` -> exit 0 (`tsc --noEmit` 0 errors, 88/88 tests passed including `killProcessTree awaits teardown of a spawned child process`).

## Regression evidence required
- New test in `tests/claude-cli.test.ts` confirms `await killProcessTree(child)` terminates a live child process cleanly, and all 87 existing tests pass without regression.

## Live-validation gaps
- Abrupt `process.exit()` fallback is verified by code inspection and unit coverage of `killProcessTree`; live multi-session monitoring remains under post-launch watch.

## Post-launch watch
- Monitor Windows Task Manager for stray `inert-mcp.mjs` / `node.exe` processes and temp-dir cleanup warnings over 7 days — owner: user.

# 6. Context

## Related docs & prior decisions
- Prior plan: `.plan/pi-1-7-perf-and-locks/` (`v0.1.4`).

# 7. Changelog
- `2026-12-04` — Hardened Windows `taskkill` tree teardown and child tracking, verified (`tsc` 0, 88/88 tests), bumped to `v0.1.5`, tagged, and pushed — coding assistant
