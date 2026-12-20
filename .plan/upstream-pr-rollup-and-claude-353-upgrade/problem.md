# 1. Problem

## Origin
- Requested by: user on `2026-12-20` — `"we have not checked upstream in a while for improvements on our pi extension pi-claude-code. look upstream to see if there are any improvements we should include and also check the sdk and claude changelog"` followed by `"fix/upgrade all"`.
- Business driver: reliability, latency/token efficiency, and version currency.

## Symptom
1. **Session-wedging replay & stream bugs:**
   - Replayed assistant turns omit `message.model`, causing Claude Code to strip signed thinking blocks on every tool loop (~1.5-2x output tokens, Issue #52 / PR #51).
   - Interrupted/aborted assistant turns with unanswered `toolCall`s cause permanent HTTP 400 (`tool_use ids were found without tool_result blocks`, Issue #49 / PR #88/#39).
   - First prompts starting with `/path` produce string `messages[0].content`, rejected by `rewriteInitialRequest` (Issue #31 / PR #32/#78).
   - Tool results containing Pi's own `[Image: original WxH...]` scale note fail with `lost a text block` (Issue #71 / PR #47).
   - Image-only or blank-text user messages fail `alignCanonicalContent` (PR #91/#55).
   - Long screenshot sessions where Claude Code evicts old images (`[media removed: request limit...]`) fail with `lost a image block` (PR #68).
   - Empty `(no content)` assistant turns are removed by Claude Code on replay, causing user message count mismatch (Issue #30).
   - Fallback replay restores message-level `output_config` from `initialSystemMessages`, causing 400 `Extra inputs are not permitted` (PR #57).
   - Consecutive user messages merge with no whitespace separator, gluing injected extension text to the prompt's last word (Issue #63).
2. **Output caps, cache misses, error classification & diagnostics:**
   - Unset `options.maxTokens` leaves `CLAUDE_CODE_MAX_OUTPUT_TOKENS` unset, capping 128k models at 32k and triggering futile compact-and-retry loops (PR #69).
   - Repeated `Today's date is YYYY-MM-DD.` system messages break prompt-cache prefix matching on warm->cold transitions and across midnight (Issue #34 / PR #35).
   - SSE `api_error` / `overloaded_error` events inside HTTP 200 streams are misclassified as non-retryable (PR #56).
   - Plan rate-limit rejections omit reset duration (`resetsAt`), preventing retry tooling from waiting (PR #81).
   - `stop_reason: "refusal"` exposes no refusal category/explanation metadata (Issue #86; CLI 2.1.345 / SDK 1.19+).
   - `getClaudeStatus` treats missing/non-boolean `loggedIn` as a logout instead of a diagnostic error and reports timeouts as kill signals (PR #45).
3. **Worker environment & Windows performance:**
   - Workers do not disable `CLAUDE_CODE_SILENT_TURN_REMINDER`, `CLAUDE_CODE_DISABLE_ATTACHMENTS`, `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG`, or `CLAUDE_CODE_DISABLE_REPLAYED_THINKING_PROBE` (PR #73/#74 + CLI 2.1.334-2.1.341).
   - Workers spawn in `process.cwd()` instead of the Pi session's `<cwd>` section (PR #75).
   - `resolveClaudeExecutable` probes every `PATH x PATHEXT` candidate via async `fs.access`, costing seconds on Windows (PR #93).
   - `TurnRelay` uses Node's default 250ms Happy Eyeballs timeout (PR #26) and creates fresh TCP/TLS connections per turn instead of pooled keep-alive sockets (PR #80 part 1).
4. **SDK & CLI version drift:**
   - Local Claude Code CLI is `2.1.334` while `2.1.353` is current (+19 releases including critical `stream-json` / `CLAUDE_CODE_EXTRA_BODY` / Windows exit fixes).
   - Agent SDK `0.3.353` introduces `SDKRateLimitInfo.overageInUse` alongside `isUsingOverage`, which `src/claude-cli.ts` does not check yet.

## Evidence
- `git log HEAD..upstream/main` = 0 commits (`upstream/main` at `d5b5e04`), while `gh pr list -R earendil-works/pi-claude-code --state open --limit 50` returned 40 open PRs and 20 open issues.
- `npm view @anthropic-ai/claude-code version` = `2.1.353`; local `claude --version` = `2.1.334`.
- `npm view @anthropic-ai/claude-agent-sdk version` = `0.3.353`; `npm view @anthropic-ai/sdk version` = `1.23.0`.
- Baseline check: `npm run check` passed; `npm test` passed 98/98 tests on `v0.1.10`.
- Code audit confirmed every gap directly in `src/billing.ts`, `src/native-types.ts`, `src/transcript.ts`, `src/turn-relay.ts`, `src/stream.ts`, and `src/claude-cli.ts`.

## Root cause
Upstream `earendil-works/pi-claude-code` has accumulated 40 unmerged community fixes since Nov 2026 while Claude Code progressed 21 releases (`2.1.332` -> `2.1.353`), introducing new reminders/behaviors (`CLAUDE_CODE_SILENT_TURN_REMINDER`, `overageInUse`, refusal fallback/metadata) and exposing edge cases in replay alignment, PATH probing, and stream error handling.

## Misdiagnoses corrected
- Believed: `git log HEAD..upstream/main` being empty meant there were no upstream improvements to adopt. Wrong because: 40 open PRs and 20 open issues on `earendil-works/pi-claude-code` contain verified fixes that have not yet been merged to `upstream/main`.
