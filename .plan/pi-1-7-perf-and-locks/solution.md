# 2. Impact & Scope

## Data surfaces affected
- [x] `pi-claude-code` source, tests, `package.json`, `release tag`, and `.plan/pi-1-7-perf-and-locks/`

## Consumers
- Local Pi 1.7.0 interactive TUI, RPC, and subagent sessions loading `@timmyjl12/pi-claude-code`.

## Severity & blast radius
- High — affects live Pi responsiveness, startup/shutdown latency, and Windows reliability.

## Non-goals
- Changing public command/tool names or breaking cross-extension contracts in workspace `INTEGRATION.md`.

# 3. Solution

## Decision & rationale
Implement all verified performance, lock-retry, lifecycle, and Pi 1.7.0 conformance fixes in place with targeted regression tests and release as patch `v0.1.4`.

## Options considered
- A. Defer non-critical fixes — con: leaves compounding hot-path, timer, or Windows lock hazards active.
- B. Full verified fix + regression tests + patch release `v0.1.4` (Chosen) — pro: closes every verified defect with deterministic test coverage.

## Risks & rollback
- Risk: subtle behavior change in edge cases — likelihood L, impact M — mitigation: full existing suite plus new regression tests verified green.
- Rollback: revert the `v0.1.4` commit / check out `v0.1.3`.

## Approval status
- User — `APPROVED` on `2026-12-01`.
