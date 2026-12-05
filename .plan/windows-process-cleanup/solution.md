# 2. Impact & Scope

## Data surfaces affected
- [x] `src/claude-cli.ts` (`getTaskkillPath()`, `onProcessExit()`, `trackChild()`, `killProcessTree()`, `ClaudeProcess.create()`, `ClaudeProcess.close()`, `ClaudeProcess.closeNow()`)
- [x] `tests/claude-cli.test.ts` (`killProcessTree` teardown regression test)
- [x] `package.json`, `package-lock.json`, release tag `v0.1.5`, and `.plan/windows-process-cleanup/`

## Consumers
- Local Pi sessions using `@timmyjl12/pi-claude-code` on Windows and POSIX.

## Severity & blast radius
- Medium — hardens Windows worker shutdown and abrupt-exit teardown without changing provider API, replay logic, or billing behavior.

## Non-goals
- Changing Claude Code CLI flags, TurnRelay streaming protocol, or POSIX process-group killing.

# 3. Solution

## Decision & rationale
Resolve `System32\taskkill.exe` via `process.env.SystemRoot || "C:\\Windows"`, keep tracked children in `activeChildren` until `"close"`/`"error"`, return an awaitable Promise from `killProcessTree()` (still `.unref()`'d so fire-and-forget callers never hang Node), and await it inside `ClaudeProcess.close()` (bounded by `CLOSE_TIMEOUT_MS`) and failed `ClaudeProcess.create()`.

## Options considered
- A. Leave `taskkill` fire-and-forget — rejected (races `rm(this.root)` and can strand `inert-mcp.mjs` if Pi exits right after `session_shutdown`).
- B. Return an awaitable `.unref()`'d Promise from `killProcessTree()`, resolve `System32\taskkill.exe`, and untrack on `"close"` (Chosen) — prevents orphans and temp-dir `EBUSY` while keeping shutdown bounded by `CLOSE_TIMEOUT_MS`.

## Risks & rollback
- Risk: `taskkill` invocation when PID already exited — likelihood M, impact L — mitigation: `stdio: "ignore"`, `.unref()`, fallback `child.kill()` on error, and bounded by `CLOSE_TIMEOUT_MS` in `close()`.
- Rollback: revert the `v0.1.5` commit or check out tag `v0.1.4`.

## Approval status
- User — `APPROVED` on `2026-12-04`.
