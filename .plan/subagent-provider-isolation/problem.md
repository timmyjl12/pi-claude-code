# 1. Problem

## Origin
- Requested by: user on `2026-12-08` — following live root-cause diagnosis of subagent child-eviction kills in `pi-agy-bridge`, fix and upgrade all sibling provider bridges.
- Business driver: session stability and preserving warm Claude Code processes across subagent runs.

## Symptom
- In-process subagent sessions spawned by `pi-subagents` run with `PI_SUBAGENT_CHILD=1` and share the parent process `ModelRuntime`. Loading `pi-claude-code` inside a child re-registered the `claude-code` provider and bound `session_shutdown` to `closeClaudeProcesses()`, terminating the parent session warm Claude processes when the child was evicted.

## Evidence & Root cause
- Audited `src/index.ts:5-31`: `claudeCodeExtension` unconditionally called `registerClaudeProcessCleanup()`, `pi.registerProvider(createClaudeCodeProvider())`, `pi.registerCommand("claude-status", ...)`, and `pi.on("session_shutdown", ...)` without checking `PI_SUBAGENT_CHILD`.
- Confirmed `../INTEGRATION.md:35-36` documents capturing `PI_SUBAGENT_CHILD === "1"` once per factory instance.

## Misdiagnoses corrected
- None — same shared-`ModelRuntime` + child-eviction teardown pattern observed live in `pi-agy-bridge`.
