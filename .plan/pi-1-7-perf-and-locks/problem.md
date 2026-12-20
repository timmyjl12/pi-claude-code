# 1. Problem

## Origin
- Requested by: user on `2026-12-01` — Pi 1.7.0 extension performance, lock/deadlock prevention, and doc-conformance audit across all 18 active extensions.
- Business driver: velocity and reliability.

## Symptom
- Pi experienced UI/streaming lag, startup/shutdown stalls, and Windows lock/lifecycle hazards across active extensions.

## Evidence & Root cause
Audited `pi-claude-code` directly against Pi 1.7.0 docs (`extensions.md`, `tui.md`, `windows.md`) and runtime (`runner.js`, `agent-session.js`). Verified defects addressed in `v0.1.4`:
- **Perf — non-blocking startup and refresh:** switch `auth.apiKey.check()` to process-free `checkClaudeAvailabilityFast()`, implement `refreshModels(context)` honoring `context.stored`, `context.force`, and `context.signal` with shared-flight abort cancellation, add `windowsHide: true`, and `.unref()` probe/queue timers.
- **Fix — shutdown cleanup and Windows process/pipe teardown:** add `session_shutdown` handler closing workers and unregistering `registerSessionResourceCleanup` (preventing `/reload` leaks), add dynamic `process.once("exit")` Windows `taskkill` fallback, destroy child stdio and bound `ClaudeProcess.close()` to 5 s, and attach `child.stdin.on("error")` to prevent uncaught `EPIPE`.
- **Fix — `TurnRelay`, `writeFrame`, reservation race, and Pi 1.7.0 hooks:** handle `upstreamRequest` `timeout`, `.unref()` `TurnRelay.server`, bound `relay.settled()`, handle `drain`/`close`/`abort` cleanly in `writeFrame()`, reject cancelled reservations instead of returning dying workers, and wire `onPayload`/`onResponse`/`onProviderStreamEvent` with deferred `start`.

## Misdiagnoses corrected
- None inside `pi-claude-code` beyond verified source-level root causes above.
