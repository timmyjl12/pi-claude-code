# 2. Impact & Scope

## Data surfaces affected
- [x] `src/native-types.ts` — message/frame `model`, `stop_details`, and refusal/keep-alive output event types
- [x] `src/billing.ts` — `RateLimitInfo.overageInUse`, `limitScope`, `errorCode`, and `isUsingUsageCredits()`
- [x] `src/transcript.ts` — `pairToolCalls()`, blank user-text pruning, `(no content)` assistant pruning, consecutive user-text separation, assistant `model` frame tagging
- [x] `src/turn-relay.ts` — `AnthropicCapture.errorType`, Happy Eyeballs >= 5s connect timeout, shared keep-alive HTTP/HTTPS agents, bounded queue cancellation/timeout
- [x] `src/stream.ts` — `responseModel`, default `maxTokens` from `model.maxTokens`, session `cwd` resolution from structured system prompt (incl. malformed diagnostics), refusal `stop_details`/diagnostic surfacing (incl. incremental-only fallback)
- [x] `src/claude-cli.ts` — sync `statSync`/`accessSync` deduped absolute PATH lookup (`commandCandidates`), strict boolean `loggedIn` + explicit timeout reporting, worker isolation env flags, replay alignment fixes (string first user, Pi image scale notes, empty text, bounded media-limit eviction, fallback `output_config`, provenance-safe repeated/midnight date reminders), `FrameHistoryDigest` model allowlist, retryable 200-stream server errors, rate-limit `retry after`, pre-retry `overageInUse` guard, refusal event capture
- [x] `tests/*.test.ts` — unit and integration regression tests for every behavior change
- [x] `package.json` / `package-lock.json` — version bump `0.1.10` -> `0.1.11`
- [x] Local global `@anthropic-ai/claude-code` CLI (`2.1.334` -> `2.1.353`)

## Consumers
- Local Pi sessions using `@timmyjl12/pi-claude-code` (`claude-code` provider) on Windows and POSIX.

## Severity & blast radius
- **High** — fixes multiple permanent session-wedging bugs, ~1.5-2x wasted thinking token usage on tool loops, multi-second Windows startup latency, and missing usage-credit guard coverage.

## Non-goals
- PR #89 (signed server compaction), PR #92 (named multi-account profiles), PR #70 (custom upstream URL/headers), PR #80 part 2 (background worker pre-warming), PR #82 (POSIX SIGTERM OTEL flushing) — new feature scope or higher lifecycle risk; excluded to keep `v0.1.11` focused on proven fixes and compatibility.
- Publishing to npm or pushing to remote unless explicitly requested.

# 3. Solution

## Decision & rationale
Adopt all verified bug fixes, Windows performance improvements, and SDK/CLI `2.1.353` hardening in one cohesive release (`v0.1.11`), upgrade the local Claude Code CLI to `2.1.353`, and verify with unit/integration tests, typecheck, independent review, and a live `2.1.353` discovery/smoke probe.

## Options considered
- A. **Minimal CLI upgrade only** — pro: tiny diff; con: leaves 15+ known session-wedging bugs, Windows PATH slowdown, and thinking-loss regression unfixed.
- B. **Cohesive rollup of verified fixes + SDK/CLI `2.1.353` upgrade (chosen)** — pro: closes every verified reliability, perf, and protocol gap with targeted tests while avoiding risky architectural rewrites; con: larger single-release surface requiring thorough test coverage and review.
- C. **Include all feature PRs (#89, #92, #70, #80 pre-warm)** — pro: maximum feature parity; con: introduces new public APIs and background process lifecycle complexity beyond what is needed.

## Design
- Preserve all existing `v0.1.10` invariants: 4-breakpoint `cache_control` cap, trailing Pi native system-injection breakpoint preservation, deterministic over-long tool-name aliasing, error-tool-result image flattening, process-free startup `auth.check()`, subagent child isolation (`PI_SUBAGENT_CHILD=1`), and Windows process-tree teardown.
- Where PR #35 moves a midnight-changed `Today's date is YYYY-MM-DD.` reminder to the request tail, `setReplayCacheBreakpoints` skips trailing date-reminder system messages (not trailing Pi native system injections) when selecting the final breakpoint.
- Keep `TurnRelay` keep-alive agents scoped to module-level `http.Agent`/`https.Agent` with `keepAlive: true`; destroy `upstreamRequest` only when the upstream stream did not end cleanly so completed sockets return to the pool without hanging process exit.

## Risks & rollback
- **Keep-alive sockets keeping test/CLI processes open** — likelihood L, impact M — mitigation: Node unrefs idle keep-alive sockets and tests run full suite to completion without hang.
- **Replay date-reminder / trailing-injection cache breakpoint interaction** — likelihood M, impact M — mitigation: only skip trailing date-reminder system messages when placing final breakpoint; verify both existing trailing-injection test and new PR #35 tests.
- **Claude Code `2.1.353` flag/discovery/protocol regression** — likelihood L, impact H — mitigation: run live `discoverClaudeModels()` and flag/smoke probe against installed `2.1.353` after upgrade.
- **Rollback:** `git checkout v0.1.10` (or revert the `v0.1.11` commit) and `npm install -g @anthropic-ai/claude-code@2.1.334` (< 2 minutes).

## Approval status
- User — `APPROVED` on `2026-12-20` (`"fix/upgrade all"`).
