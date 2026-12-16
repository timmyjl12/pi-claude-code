# 9. Behavior Delta

## Added / Modified Requirements
- **Fix — missed child exit / 20 s hang in discovery:** check `child.exitCode !== null` / `signalCode !== null` in `childExit()` and attach `exitPromise` before draining stdout in `discoverClaudeModels()` (`src/claude-cli.ts`).
- **Fix — unawaited Windows shutdown teardown:** await `Promise.allSettled([...activeChildren].map(killProcessTree))` in `closeClaudeProcesses()` (`src/claude-cli.ts`).

## Removed Requirements
None. All existing user-facing commands, tools, keybindings, `peerDependencies`, and cross-extension contracts remain preserved.
