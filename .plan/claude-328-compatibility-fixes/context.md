# 5. Verification & Acceptance

## Commands & expected results
- V1: npm test; npm run check; claude --version → baseline 64/64 tests and typecheck pass; installed version 2.1.321 confirmed.
- V2: targeted node --test stream/turn-relay/model-catalog/transcript tests → newly added assertions fail for the documented old behavior before source edits; output saved under evidence/.
- V3: node --test tests/stream.test.ts tests/turn-relay.test.ts → stream fixes pass with exactly one text/thinking end and open-tool errors.
- V4: node --test tests/model-catalog.test.ts tests/transcript.test.ts → exact old/current routes and capability selector/body checks pass.
- V5: npm test; npm run check; audit cut-stream reproductions → all existing/new tests pass; text repro gains text_end and tool repro becomes an error; independent reviewer finds no blocking issue.
- V6: npm install -g @anthropic-ai/claude-code@2.1.328; claude --version; real discoverClaudeModels → exact 2.1.328 and successful current model discovery/mapping.
- V7: git diff --check; git status --short; final diff review → only intended source/tests/plan changes, no unintended artifacts or failing checks.
- V8: targeted alias-only retargeting, unsupported/default effort, late/mixed tool events, and relay error tests → new cases fail before correction and pass afterward; full validation rerun.
- V9: high-only/minimal and effort:false selector checks, context-variant/default route checks, and a second message_stop after late tool stop → new cases fail before correction and pass afterward.
- V10: nativeModel(mapped.id) for base and [1m] discoveries in both orders → variant IDs and exact launch routes survive selection; full validation rerun.

## Regression evidence required
- RED output for each new behavior before implementation and GREEN output afterward.
- Full npm test/typecheck logs and independent review after implementation.
- Global CLI version and live discovery output after cutover.

## Live-validation gaps
- Authenticated completion and tool-call smoke are excluded to avoid subscription-quota spend. Fake-process/SSE regressions and real shouldQuery:false discovery cover the changed protocol paths without a completion.

## Post-launch watch
- On the next real provider use, watch for duplicate/missing end events, incomplete tool errors, exact model IDs, and thinking-option behavior. Any authenticated smoke failure reopens implementation before release.

# 6. Context

## Files & symbols
- src/stream.ts EventTranslator — owns Pi event translation and open-block state.
- src/turn-relay.ts AnthropicCapture — owns upstream SSE reconstruction and complete flag.
- src/model-catalog.ts modelFromDiscovery/nativeModel/buildExtraBody collaborators — owns routes and capability metadata.
- src/transcript.ts buildExtraBody — emits thinking and output_config.effort.
- tests/ — existing fake-command, SSE, and catalog regression patterns.

## Related docs & prior decisions
- ../claude-sdk-upstream-audit/AUDIT.md — requirements and evidence baseline.
- Agent SDK 0.3.328 / CLI 2.1.328 / Messages SDK 1.10.0 — pinned compatibility targets.

## Glossary
- Open block: content_block_start has arrived without its matching content_block_stop.
- Exact route: a full Claude model ID sent unchanged rather than a moving alias.
- Adaptive effort: output_config.effort used only for models advertising adaptive thinking/effort.

## Open questions
- None before build. Any additional finding becomes a task before implementation.

# 7. Changelog
- 2026-11-19 — Implementation plan activated from completed audit.
- 2026-11-19 — T1 baseline verified: 64/64 tests, TypeScript, and CLI 2.1.321; T2 RED phase started.
- 2026-11-19 — T2 RED verified: 10 targeted failures; T3 stream implementation started.
- 2026-11-19 — T3 GREEN verified: 13/13 stream and relay tests pass; T4 model implementation started.
- 2026-11-19 — T4 GREEN verified: 12/12 model and transcript tests pass; full validation and independent review started.
- 2026-11-19 — Full suite 72/72 and TypeScript passed; independent reviewer found alias-only, effort-enforcement, and late-tool gaps, so T8 opened and CLI upgrade remains on hold.
- 2026-11-19 — T8 verified all new review regressions green, including retryable incomplete-tool reporting; full revalidation resumed.
- 2026-11-19 — Re-review found effort normalization, context/default routing, and relay latch-reset gaps; T9 opened and CLI cutover remains paused.
- 2026-11-19 — T9 verified normalized effort, stable context/default routes, and sticky relay rejection; full validation resumed.
- 2026-11-19 — Review confirmed effort/default/relay fixes but found published [1m] IDs lose their suffix; T10 opened.
- 2026-11-19 — T10 verified published [1m] IDs and launch routes in both orders; final validation resumed.
- 2026-11-19 — T5 complete: 81/81 tests, TypeScript, fixed reproductions, and independent SHIP verdict; T6 global CLI upgrade started.
- 2026-11-19 — T6 complete: global CLI 2.1.328 and existing Max auth verified; all 14 live routes exact; T7 cleanup started.
- 2026-11-19 — Plan DONE: final 81/81 tests and TypeScript, intended diff only, reviewer artifacts preserved under .plan, and all cutover/evidence checks reconciled.
