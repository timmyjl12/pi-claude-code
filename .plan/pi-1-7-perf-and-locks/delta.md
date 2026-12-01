# 9. Behavior Delta

## Added / Modified Requirements
- **Perf — non-blocking startup and refresh:** switch `auth.apiKey.check()` to process-free `checkClaudeAvailabilityFast()`, implement `refreshModels(context)` honoring `context.stored`, `context.force`, and `context.signal` with shared-flight abort cancellation, add `windowsHide: true`, and `.unref()` probe/queue timers.
- **Fix — shutdown cleanup and Windows process/pipe teardown:** add `session_shutdown` handler closing workers and unregistering `registerSessionResourceCleanup` (preventing `/reload` leaks), add dynamic `process.once("exit")` Windows `taskkill` fallback, destroy child stdio and bound `ClaudeProcess.close()` to 5 s, and attach `child.stdin.on("error")` to prevent uncaught `EPIPE`.
- **Fix — `TurnRelay`, `writeFrame`, reservation race, and Pi 1.7.0 hooks:** handle `upstreamRequest` `timeout`, `.unref()` `TurnRelay.server`, bound `relay.settled()`, handle `drain`/`close`/`abort` cleanly in `writeFrame()`, reject cancelled reservations instead of returning dying workers, and wire `onPayload`/`onResponse`/`onProviderStreamEvent` with deferred `start`.

## Removed Requirements
None. All existing user-facing commands, tools, keybindings, and cross-extension contracts remain preserved.
