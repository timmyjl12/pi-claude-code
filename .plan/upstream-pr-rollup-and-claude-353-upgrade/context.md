# 5. Verification & Acceptance

## Commands & expected results
- `V1`: `npm run check && npm test` -> exit 0, TypeScript clean, all existing 98 tests + all new regression tests pass. Artifact: `evidence/V1-check-and-test.txt`.
- `V2`: `claude --version` -> `2.1.353 (Claude Code)` + live `discoverClaudeModels()` + live route mapping check against `2.1.353`. Artifact: `evidence/V2-claude-353-live.txt`.
- `V3`: Independent code review of `git diff` via `reviewer` subagent -> zero unresolved Critical/High defects. Artifact: `evidence/review-2026-12-20.md`.

## Regression evidence required
- `evidence/V1-check-and-test.txt` covering all 98 baseline tests plus unit/integration regressions for R1–R10.
- `evidence/V2-claude-353-live.txt` confirming Claude Code `2.1.353` model discovery and compatibility.

## Live-validation gaps
- Cryptanalysis refusal fallback (`model_refusal_no_fallback` / `stop_details`) and real Anthropic overage (`overageInUse: true`) cannot be intentionally triggered on a live subscription without risking account charges or false-positive prompts; both are verified with deterministic unit/fixture tests matching Agent SDK `0.3.353` and `@anthropic-ai/sdk@1.23.0` wire schemas.

## Post-launch watch
- Watch Pi multi-turn coding sessions on Claude Code `2.1.353` for 1 week (owner: user) — trigger: any replay alignment error, unexpected refusal, or cache-read drop opens a follow-up plan.

# 6. Context

## Files & symbols
- `src/native-types.ts` — `NativeMessage`, `NativeFrame`, `NativeOutputEvent`
- `src/billing.ts` — `RateLimitInfo`, `isUsingUsageCredits`
- `src/transcript.ts` — `prepareMessages`, `pairToolCalls`, `userContent`, `assistantContent`, `prepareFrames`, `buildExtraBody`
- `src/turn-relay.ts` — `AnthropicCapture`, `TurnRelay`, shared keep-alive agents
- `src/stream.ts` — `EventTranslator`, `mapStopReason`, `resolveSessionCwd`, `streamClaudeCode`
- `src/claude-cli.ts` — `commandCandidates`, `resolveClaudeExecutable`, `captureProcess`, `getClaudeStatus`, `processEnvironment`, `setReplayCacheBreakpoints`, `alignCanonicalContent`, `rewriteInitialRequest`, `FrameHistoryDigest`, `ClaudeProcess.run`

## Related docs & prior decisions
- `.plan/claude-sdk-upstream-audit/AUDIT.md` — prior audit baseline (`2.1.328` / `0.3.328` / `1.10.0`)
- `.plan/claude-tool-name-aliases/` — `v0.1.10` tool aliasing contract
- `earendil-works/pi-claude-code` PRs #26, #32, #35, #39, #45, #47, #51, #55, #56, #57, #68, #69, #73, #74, #75, #78, #80, #81, #88, #91, #93 and Issues #30, #31, #34, #49, #52, #63, #71, #72, #86

# 7. Changelog
- `2026-12-20` — Created plan `ACTIVE`; T1 audit completed.
- `2026-12-20` — Completed T2–T12: follow-up review Approved, 113/113 tests passing on `v0.1.11`, local CLI upgraded `2.1.334` -> `2.1.353` with live verification, merged into `main`, tagged `v0.1.11`, pushed to `origin`. Closed plan `DONE`.
