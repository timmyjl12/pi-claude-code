# 9. Behavior Delta

## Added / Modified Requirements
- **Awaitable Windows tree-kill:** WHEN `killProcessTree(child)` is called on a spawned child on `win32`, THEN it resolves `System32\taskkill.exe`, runs `/F /T /PID <pid>` with `windowsHide: true` even if a wrapper process already exited, destroys child stdio, and returns a Promise that resolves on teardown (verified by `tests/claude-cli.test.ts`).
- **Close-bounded shutdown tracking:** WHEN `ClaudeProcess.close()` or `process.once("exit")` runs on `win32`, THEN tracked children remain eligible until `"close"`/`"error"` and `close()` awaits `killTask` within `CLOSE_TIMEOUT_MS` before removing `this.root` (verified by `npm run check && npm test`).

## Removed Requirements
None. All provider auth, streaming, replay, and billing contracts remain unchanged.
