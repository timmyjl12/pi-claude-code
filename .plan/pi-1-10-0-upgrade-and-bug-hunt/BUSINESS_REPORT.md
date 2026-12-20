# 8. Business Report

## Problem
- Pi upgraded from `1.7.0` to `1.10.0` with new APIs (`pi.appendUsage`, model `label`/`rank`, restricted thinking levels, Kitty CSI-u handling, session directory changes) and `pi-claude-code` had not yet been audited or tested against `1.10.0`.

## What shipped
- Released `v0.1.8` (`0.1.7` -> `0.1.8`, commit `abecb00` on `local-patches`): Upgraded dev dependencies to Pi 1.10.0, fixed missed child exit / 20 s hang in `discoverClaudeModels` and `childExit`, and awaited Windows tree-kill teardown in `closeClaudeProcesses()`.

## Success metrics
- Automated quality gate (`npm run check && npm test`) — target 100% pass -> achieved (tsc 0 errors, 92/92 tests passed) on `2026-12-14`.
- Secrets/PII scan — target 0 findings -> 15 files, 0 finding(s), 2 allow-listed.
- Pi 1.10.0 live loader check — 18/18 extensions loaded, 0 errors.

## Decisions requested
- Run `scripts/publish.mjs` interactively when ready to publish to npm.

## What does not change
- Existing user settings, commands, tools, `peerDependencies`, and cross-extension contracts remain unchanged.
