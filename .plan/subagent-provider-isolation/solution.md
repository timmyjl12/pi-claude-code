# 2. Impact & Scope

## Data surfaces affected
- [x] `src/index.ts` (`claudeCodeExtension` entry guard)
- [x] `tests/perf-and-locks.test.ts` (subagent child isolation regression test)
- [x] `package.json`, `package-lock.json`, release tag `v0.1.7`, and `.plan/subagent-provider-isolation/`

## Consumers
- Local Pi sessions using `@timmyjl12/pi-claude-code` while spawning subagents via `pi-subagents`.

## Severity & blast radius
- High — prevents subagent eviction from closing warm parent Claude processes; zero behavior change for top-level sessions.

## Non-goals
- Changing Claude Code CLI flags, native replay, cache-control handling, or top-level `session_shutdown` cleanup.

# 3. Solution

## Decision & rationale
Capture `const isSubagentChild = process.env.PI_SUBAGENT_CHILD === "1";` at the top of `claudeCodeExtension` and return immediately when true. Subagent children already inherit the `claude-code` provider from the parent `ModelRuntime`.

## Options considered
- A. Early return on `PI_SUBAGENT_CHILD === "1"` (Chosen) — matches `../INTEGRATION.md`, zero provider clobbering, zero duplicate cleanup/command registration.
- B. Reference-count child vs parent sessions globally — unnecessary complexity across `/reload`.

## Risks & rollback
- Risk: standalone shell with `PI_SUBAGENT_CHILD=1` exported skips registration — likelihood L, impact L — matches Pi subagent convention.
- Rollback: revert `v0.1.7` commit or check out `v0.1.6`.

## Approval status
- User — `APPROVED` on `2026-12-08` (fix, upgrade, plan update, commit, tag, push).
