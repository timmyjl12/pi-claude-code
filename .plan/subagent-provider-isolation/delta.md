# 9. Behavior Delta

## Added Requirements
- **Subagent child no-op (`PI_SUBAGENT_CHILD=1`):** WHEN `claudeCodeExtension(pi)` is invoked with `process.env.PI_SUBAGENT_CHILD === "1"`, THEN it registers zero providers, zero commands, zero `session_shutdown` handlers, and no extra process-exit cleanup handler (verified by `tests/perf-and-locks.test.ts`).

## Modified Requirements
- None for top-level sessions (`PI_SUBAGENT_CHILD !== "1"`).

## Removed Requirements
- None.
