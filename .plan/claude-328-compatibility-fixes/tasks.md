# 4. Tasks

## Discover
- [x] T1 — Confirm baseline, source contracts, and regression design (Discover, DONE, V1: evidence/V1-baseline-npm-test.txt, evidence/V1-baseline-npm-check.txt)
- [x] T2 — Add stream/model regression tests and capture expected RED failures (Build, DONE, V2: evidence/V2-red-targeted.txt)
- [x] T3 — Implement stream finalization/completeness fixes and reach GREEN (Build, DONE, V3: evidence/V3-green-stream.txt)
- [x] T4 — Implement exact routing and thinking-capability fixes and reach GREEN (Build, DONE, V4: evidence/V4-green-models.txt)
- [x] T8 — Resolve independent-review findings for alias-only routes, effort enforcement, and late tool events (Build, DONE, V8: evidence/V8-green-review-findings.txt, evidence/V8-green-cli-error.txt)
- [x] T9 — Normalize effort allowlists, context-variant/default routes, and sticky relay rejection (Build, DONE, V9: evidence/V9-green-state-policy.txt, evidence/V9-green-effort-guards.txt)
- [x] T10 — Preserve discovered [1m] IDs and capability keys through launch routing (Build, DONE, V10: evidence/V10-green-variant-ids.txt)

## Validate
- [x] T5 — Run full tests, typecheck, audit reproductions, and independent code review (Validate, DONE, V5: evidence/V5-ship-npm-test.txt, evidence/V5-ship-npm-check.txt, evidence/V5-ship-validation.json, evidence/V5-ship-review.md)

## Cutover
- [x] T6 — Upgrade global Claude Code to 2.1.328 and verify version/live discovery (Cutover, DONE, V6: evidence/V6-installed-cli-version.txt, evidence/V6-validation.json, evidence/V6-auth-status.json)

## Cleanup
- [x] T7 — Review final diff, reconcile evidence, and close the plan (Cleanup, DONE, V7: evidence/V7-plan-reconciliation.json, evidence/V7-final-npm-test.txt, evidence/V7-final-npm-check.txt)

## Task changelog
- 2026-11-19 — Plan activated; T1 started.
- 2026-11-19 — T1 DONE: baseline 64/64 tests and typecheck passed; CLI 2.1.321 confirmed; T2 started.
- 2026-11-19 — T2 DONE: 10 expected targeted failures captured across stream, relay, routing, and thinking; T3 started.
- 2026-11-19 — T3 DONE: 13/13 stream and relay tests pass; T4 model implementation started.
- 2026-11-19 — T4 DONE: 12/12 model and transcript tests pass; full validation started.
- 2026-11-19 — Independent review returned NO-SHIP with three additional edge cases; T8 opened before revalidation and CLI cutover.
- 2026-11-19 — T8 DONE: all alias-only, effort, late/mixed tool, and retryable relay-error regressions pass; T5 revalidation resumed.
- 2026-11-19 — Re-review returned NO-SHIP on effort normalization, context/default routing, and relay latch reset; T9 opened before cutover.
- 2026-11-19 — T9 DONE: normalized selector/body effort policy, distinct context/default routes, and sticky relay rejection all pass; T5 resumed.
- 2026-11-19 — Final review found published [1m] IDs still dropped their suffix before launch; T10 opened for end-to-end variant routing.
- 2026-11-19 — T10 DONE: nativeModel(mapped.id) preserves base and [1m] routes in both discovery orders; final validation resumed.
- 2026-11-19 — T5 DONE: 81/81 tests and TypeScript pass; independent reviewer returned SHIP; T6 CLI cutover started.
- 2026-11-19 — T6 DONE: global CLI 2.1.328, 14 exact live routes, and existing Max auth verified; T7 cleanup started.
- 2026-11-19 — T7 DONE: final 81/81 tests and TypeScript pass, scope/evidence reconciled, reviewer artifacts moved under .plan, and plan closed DONE.
