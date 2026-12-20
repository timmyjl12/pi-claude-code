# 9. Behavior Delta

## ADDED Requirements
- **R1 (Replayed Thinking Preservation — PR #51):** WHEN an assistant message with a model or `responseModel` is prepared for replay, THEN its `NativeFrame.message.model` is set to `responseModel ?? model`, `EventTranslator` records `output.responseModel` when `message.model !== model.id`, and `FrameHistoryDigest` ignores `message.model` so warm continuation matches `commit()`.
- **R2 (Orphaned Tool Calls & Interrupted Turns — PR #88/#39):** WHEN Pi history contains assistant turns with `stopReason` `"error"` or `"aborted"`, OR a valid assistant `toolCall` with no matching `toolResult` before the next non-system message or end of history, THEN `prepareMessages` drops the errored/aborted assistant turn (and any stale `toolResult` for it) and synthesizes an error `toolResult` (`"No result provided"`) for each unanswered `toolCall`.
- **R3 (Replay Alignment Hardening — PR #32/#78, #47, #91/#55, #68, Issue #30, #63):**
  - WHEN `rewriteInitialRequest` receives a string `messages[0].content`, THEN it normalizes and rebuilds it instead of throwing `"missing its initial user message"`.
  - WHEN canonical tool-result content already includes a `[Image: original WxH...]` scale note after an image, THEN `alignCanonicalContent` does not consume it as Claude Code's note and preserves all subsequent text blocks.
  - WHEN a user message contains blank/empty text blocks (e.g., image-only prompt), THEN `userContent` drops them and `alignCanonicalContent` skips empty canonical text blocks.
  - WHEN Claude Code evicts older images due to request media limits (leaving `[media removed: request limit...]`), THEN `alignCanonicalContent` retains the eviction note (or skips the dropped leading image) instead of throwing `lost a image block`.
  - WHEN an assistant message's sole content is Claude Code's `(no content)` placeholder, THEN `assistantContent` returns `[]` so `prepareFrames` skips it and merges adjacent user messages identically to Claude Code.
  - WHEN `prepareFrames` merges consecutive user messages ending/starting with text blocks, THEN it separates them with `\n\n` if the second text does not start with whitespace.
- **R4 (Default Output Budget — PR #69):** WHEN `streamClaudeCode` is called without `options.maxTokens` and `model.maxTokens > 0`, THEN `buildExtraBody` sets `max_tokens` to `model.maxTokens` (propagating `CLAUDE_CODE_MAX_OUTPUT_TOKENS`).
- **R5 (Retryable 200-Stream Server Errors & Rate-Limit Reset Hint — PR #56, #81):**
  - WHEN an HTTP 200 SSE stream delivers an `error` event of type `api_error` or `overloaded_error`, THEN `ClaudeProcess.run` throws a retryable `Claude Code upstream server error (...)`.
  - WHEN a turn fails with a `rate_limit_event` where `status === "rejected"` and `resetsAt` is in the future, THEN the error detail includes `, retry after <seconds>s`.
- **R6 (Fallback `output_config` & Repeated/Midnight Date Reminders — PR #57, #35):**
  - WHEN `rewriteInitialRequest` restores `initialSystemMessages` without `nativeSystemInjections`, THEN message-level `output_config` is stripped from the restored copies.
  - WHEN later system messages repeat text already in the leading system messages, THEN they are dropped; WHEN a newer `Today's date is YYYY-MM-DD.` reminder appears past the leading block, THEN only the newest date reminder is moved to the tail after the final cache breakpoint (while trailing Pi native system injections still receive the tail breakpoint).
- **R7 (Session `cwd` — PR #75):** WHEN Pi's current system message has a `cwd` section `<cwd>\n<abs-dir>\n</cwd>` pointing to an existing directory, THEN Claude Code spawns in that directory; invalid/missing directories fall back to `process.cwd()` with a diagnostic.
- **R8 (Worker Env Hardening & Billing Guard — PR #73, #74, SDK 0.3.353, CLI 2.1.339–2.1.353):**
  - Workers set `CLAUDE_CODE_SILENT_TURN_REMINDER=off`, `CLAUDE_CODE_DISABLE_ATTACHMENTS=1`, and `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG=1`.
  - Billing guard triggers when either `rateLimit.isUsingOverage === true` OR `rateLimit.overageInUse === true`.
- **R9 (Refusal Diagnostics & Single-Request Invariant — Issue #86, CLI 2.1.345 / SDK 1.19+):** WHEN `stop_reason === "refusal"` (including when Claude Code attempts a native refusal-fallback second POST that `TurnRelay` denies to preserve the single-request-per-turn invariant), THEN the original refusal completes cleanly with any `message.stop_details` (`category`, `explanation`) and/or `model_refusal_no_fallback`/`model_refusal_fallback` details included in the error message and attached as a `claude-code.refusal` diagnostic.
- **R10 (Windows PATH Perf, Status Validation & Relay Networking — PR #93, #45, #26, #80p1):**
  - `resolveClaudeExecutable` and `resolvePowerShell` use synchronous non-throwing `statSync` + `accessSync` fallback on `EACCES`, deduplicating candidates case-insensitively on Windows.
  - `getClaudeStatus` requires a boolean `loggedIn` (non-boolean -> `diagnostic: true` without echoing raw payload) and `captureProcess` reports timeouts as `timed out after <ms>ms`.
  - `TurnRelay` uses `autoSelectFamilyAttemptTimeout >= 5000` and shared keep-alive HTTP/HTTPS agents without tearing down cleanly completed pooled sockets.
- **R11 (Claude Code `2.1.353` Runtime Verification):** Local `@anthropic-ai/claude-code` upgraded to `2.1.353` passes live `discoverClaudeModels()` and request smoke verification.

## MODIFIED Requirements
- **Default `CLAUDE_CODE_MAX_OUTPUT_TOKENS` (from R4):** Previously left unset (`default`, i.e., Claude Code's 32k cap) when `options.maxTokens` was omitted; now defaults to `model.maxTokens` when positive (e.g., `128000` for Opus 5.5). All other `v0.1.10` requirements remain intact and verified by the existing test suite.
