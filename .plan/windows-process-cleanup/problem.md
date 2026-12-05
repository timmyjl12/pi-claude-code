# 1. Problem

## Origin
- Requested by: user on `2026-12-04` — audit `agy` and `pi` for leaked/orphan Windows processes and harden owned extensions without modifying core Pi.
- Business driver: reliability and preventing stranded `node.exe` (`inert-mcp.mjs`) workers and `EBUSY` temp directory cleanup errors on Windows.

## Symptom
- On Windows, `killProcessTree()` spawned fire-and-forget async `"taskkill"` via `PATH`, skipped teardown whenever `child.exitCode !== null`, and `trackChild()` untracked on `"exit"` before stdio pipes closed—letting descendants like `inert-mcp.mjs` outlive a `.cmd` wrapper or race `rm(this.root)` during shutdown.

## Evidence & Root cause
- Audited `src/claude-cli.ts:800-891, 1588-1594, 1811-1841`:
  - `onProcessExit()` and `killProcessTree()` invoked bare `"taskkill"` via `PATH` and bailed on `child.exitCode !== null`.
  - `trackChild()` removed children from `activeChildren` on `"exit"`, so if a `.cmd` shim exited while child processes still held stdio handles, `onProcessExit()` skipped them.
  - `ClaudeProcess.close()` did not await `taskkill` completion before attempting `rm(this.root)`.

## Misdiagnoses corrected
- Confirmed warm-worker LRU eviction, `TurnRelay` cleanup, and `session_shutdown` wiring were already solid; only the Windows tree-kill awaiting and `"close"`-based tracking edge cases remained.
