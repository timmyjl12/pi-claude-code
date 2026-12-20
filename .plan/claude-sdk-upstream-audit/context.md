# 5. Verification & Acceptance

## Commands & expected results
- V1: git fetch upstream --tags --prune; git log --oneline HEAD..upstream/<default>; git diff HEAD...upstream/<default> -- src tests package.json README.md ARCHITECTURE.md → exact upstream-only commits and relevant diffs saved under evidence/.
- V2: npm view @anthropic-ai/claude-agent-sdk@0.3.328 ...; npm pack @anthropic-ai/claude-agent-sdk@0.3.328; inspect shipped declarations → local CLI flags and streamed message shapes either match or produce cited gaps.
- V3: documented findings link every recommendation to local/upstream/SDK evidence; no unsupported version-only claims.
- V4: npm test; npm run check; claude --version → tests and typecheck pass; installed CLI version recorded.
- V5: final audit states upstream disposition, SDK compatibility verdict, residual live-validation gaps, and prioritized next actions.
- V6: git status --short; plan checklist and evidence references reconcile → only intended audit artifacts changed, no provider source edits.

## Regression evidence required
- Existing npm test and npm run check outputs saved under evidence/.
- Saved upstream diff/history and SDK declaration excerpts supporting findings.

## Live-validation gaps
- Authenticated live Claude completion was not run to avoid spending the user's subscription quota during a read-only check. Actual CLI 2.1.328 discovery did run successfully with `shouldQuery: false`; unit/fake-process checks cover the turn protocol, and the cut-stream issue was reproduced locally without network access.

## Post-launch watch
- No launch planned. If a follow-up change is made, watch streaming/tool relay/process lifecycle tests and an authenticated smoke turn; regressions reopen implementation work.

# 6. Context

## Files & symbols
- src/claude-cli.ts:430-500, :797-819, :1180-1465 — CLI discovery, frame replay, worker launch, result/lifecycle handling.
- src/stream.ts:148-182, :195-216, :277-294 — event translation and the missing open-block finalization at `message_stop`.
- src/turn-relay.ts:45-90 — SSE accumulation; open tool arguments prevent completion, while open text/thinking blocks do not.
- src/model-catalog.ts:32-101, :129-243 — static fallback rows and dynamic live-catalog mapping.
- src/transcript.ts:390-416 — adaptive/disabled thinking and low-through-max effort bodies match Messages SDK 1.10.0.
- tests/ — existing regression suite.

## Related docs & prior decisions
- https://github.com/earendil-works/pi-claude-code — upstream source.
- npm @anthropic-ai/claude-agent-sdk — SDK declarations and release metadata.
- npm @anthropic-ai/claude-code — installed executable package/release metadata.
- npm @anthropic-ai/sdk 1.10.0 — Messages API content, streaming, thinking, effort and stop-reason contracts.

## Glossary
- Agent SDK: TypeScript library wrapping Claude Code; not a direct dependency of this provider.
- Claude Code CLI: executable this provider appears to launch; its stream-json protocol is the compatibility boundary.

## Open questions
- Which upstream changes are absent locally? — RESOLVED T1: none; upstream/main is an ancestor of HEAD.
- Does the latest CLI support every flag and message shape used locally? — RESOLVED T2/T5: flags and normal discovery pass; final findings cover open-block stream completion, cold/offline explicit model routing, and thinking-capability metadata.
- What is the currently installed CLI version? — RESOLVED T4: npm-global 2.1.321; latest 2.1.328 is available.

# 7. Changelog
- 2026-11-19 — Audit plan activated; initial local and npm baselines recorded.
- 2026-11-19 — T1 verified: upstream/main d5b5e04 is an ancestor of HEAD; no upstream-only commits; local branch is nine commits ahead.
- 2026-11-19 — T2 verified against Agent SDK 0.3.328, Messages SDK 1.10.0 and CLI 2.1.328; live discovery mapped all 14 routes; cut-text reproduction produced done without text_end; fallback metadata is stale.
- 2026-11-19 — T3 completed AUDIT.md; evidence link check passed for all 13 local links.
- 2026-11-19 — T4 passed: 64/64 tests and TypeScript; installed CLI 2.1.321 is seven patch releases behind latest 2.1.328.
- 2026-11-19 — Independent review completed; zero-delta tool acceptance and fresh-process wrong-model routes reproduced; thinking-capability selector/body gap verified; AUDIT.md revised to require stream and model fixes before CLI upgrade.
- 2026-11-19 — Plan DONE: all tasks and scope surfaces reconciled; final TypeScript passed; only .plan/ audit artifacts are untracked and no tracked provider source changed.
