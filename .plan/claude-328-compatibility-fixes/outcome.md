# 10. Outcome

Entries are added as each task verification completes.

## T1 — Confirm baseline, source contracts, and regression design
Confirmed the existing 64 tests and TypeScript pass on npm-global Claude 2.1.321. Reviewed the fake-process/SSE test patterns, built-in model capabilities, open-block lifecycle, and exact-route/capability requirements; the targeted TDD design is ready.
_Captured: 2026-11-19 · verification: V1, evidence/V1-baseline-npm-test.txt, evidence/V1-baseline-npm-check.txt, evidence/V1-baseline-cli-version.txt_

## T2 — Add stream/model regression tests and capture expected RED failures
Added fake-process cut-stream cases, a zero-delta relay capture case, fresh/order-independent model routes, and thinking selector/body checks. The targeted run produced 10 expected failures and left the normal-stream control passing, proving the tests distinguish the old defects.
_Captured: 2026-11-19 · verification: V2, evidence/V2-red-targeted.txt_

## T3 — Implement stream finalization/completeness fixes and reach GREEN
EventTranslator now removes closed blocks from its open map, closes remaining text/thinking at message_stop, and rejects any open tool at finish. AnthropicCapture tracks tool blocks from content_block_start and requires none open for completion; all 13 stream/relay tests pass without duplicate end events.
_Captured: 2026-11-19 · verification: V3, evidence/V3-green-stream.txt_

## T4 — Implement exact routing and thinking-capability fixes and reach GREEN
Fallback aliases now target the current 5.5 catalog while explicit older IDs remain available as exact routes, and alias registration cannot overwrite an exact route. Live thinking capabilities now shape Pi's selector and request bodies, including off handling and explicit rejection of non-adaptive reasoning; all 12 model/transcript tests pass.
_Captured: 2026-11-19 · verification: V4, evidence/V4-green-models.txt_

## T8 — Resolve independent-review findings for alias-only routes, effort enforcement, and late tool events
Canonical model IDs now always use exact routes regardless of alias-only rows or retargeting. Live effort capabilities validate explicit requests and choose the default, and tool incompleteness is latched at message_stop so late stops cannot produce toolcall_end/done; relay errors remain accurate and retryable. All new review regressions pass, including normal relay tool calls and mixed text/tool cuts.
_Captured: 2026-11-19 · verification: V8, evidence/V8-green-review-findings.txt, evidence/V8-green-cli-error.txt_

## T9 — Normalize effort allowlists, context-variant/default routes, and sticky relay rejection
Selector and request effort now share the same adaptive/allowlist policy, including minimal and supportsEffort:false. Base and [1m] routes remain distinct in either discovery order, default stays a moving default alias, and relay incompleteness stays latched through repeated message_stop frames; all targeted and added guard tests pass.
_Captured: 2026-11-19 · verification: V9, evidence/V9-green-state-policy.txt, evidence/V9-green-effort-guards.txt_

## T10 — Preserve discovered [1m] IDs and capability keys through launch routing
Published model IDs now retain advertised [1m] suffixes, while built-in metadata lookup and base/variant wire routes use separate base and suffixed keys. Alias-only variants avoid double suffixes, default remains special, and nativeModel(mapped.id) passes in both discovery orders.
_Captured: 2026-11-19 · verification: V10, evidence/V10-green-variant-ids.txt_

## T5 — Run full tests, typecheck, audit reproductions, and independent code review
All 81 tests and TypeScript pass, the original cut-stream reproductions remain fixed, and iterative independent findings through [1m] launch routing were resolved with regression coverage. The resumed second_opinion reviewer returned SHIP with no remaining blocker for the global CLI upgrade.
_Captured: 2026-11-19 · verification: V5, evidence/V5-ship-npm-test.txt, evidence/V5-ship-npm-check.txt, evidence/V5-ship-validation.json, evidence/V5-ship-review.md_

## T6 — Upgrade global Claude Code to 2.1.328 and verify version/live discovery
Installed npm-global @anthropic-ai/claude-code@2.1.328 and confirmed the executable and package versions. Real discovery returned 14 models with exact launch routes and correct thinking levels, and the existing Max claude.ai login remains available; npm's stale-cleanup warning did not prevent cutover.
_Captured: 2026-11-19 · verification: V6, evidence/V6-installed-cli-version.txt, evidence/V6-installed-cli-package.txt, evidence/V6-validation.json, evidence/V6-auth-status.json_

## T7 — Review final diff, reconcile evidence, and close the plan
Final 81/81 tests and TypeScript pass, the diff has no suppression or whitespace errors, all six scope surfaces are ticked, and only intended source/test/plan changes remain. Reviewer .omp reports were moved into evidence/reviewer-reports, README/BUSINESS_REPORT were refreshed, and the plan is DONE.
**Deviation from plan:** Review-driven fixes added src/claude-cli.ts and tests/claude-cli.test.ts to the declared scope; the scope record was updated before closure.
_Captured: 2026-11-19 · verification: V7, evidence/V7-plan-reconciliation.json, evidence/V7-final-npm-test.txt, evidence/V7-final-npm-check.txt, evidence/V7-reviewer-artifacts.txt_
