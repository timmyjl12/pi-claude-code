# 4. Tasks

## Discover
- [x] T1 — Capture local/upstream baselines and identify relevant upstream changes (Discover, DONE, V1: evidence/V1-upstream-gap.txt)
- [x] T2 — Map the local Claude CLI protocol surface to the latest Agent SDK declarations and CLI metadata (Discover, DONE, V2: evidence/V2-missing-content-block-stop-repro.json, evidence/V2-live-latest-mapped-models.json)

## Build
- [x] T3 — Write evidence-backed findings and minimal recommendations; make no provider code changes unless separately justified (Build, DONE, V3: AUDIT.md, evidence/V3-audit-link-check.json)

## Validate
- [x] T4 — Run the existing test suite, TypeScript check, and local CLI version check (Validate, DONE, V4: evidence/V4-npm-test.txt, evidence/V4-npm-check.txt, evidence/V4-installed-cli-version.txt)

## Cutover
- [x] T5 — Deliver the audit result and any recommended upgrade sequence; no provider cutover (Cutover, DONE, V5: AUDIT.md, evidence/V5-final-audit-check.json, evidence/V5-independent-review.md)
- [x] T6 — Reconcile evidence, repository status, and audit record (Cleanup, DONE, V6: evidence/V6-plan-reconciliation.json, evidence/V6-git-status.txt, evidence/V6-npm-check.txt)

## Task changelog
- 2026-11-19 — Plan created; T1 started.
- 2026-11-19 — T1 DONE: upstream/main is an ancestor of HEAD; zero upstream-only commits; T2 started.
- 2026-11-19 — T2 DONE: latest SDK/CLI comparison and live discovery completed; one cut-stream gap and stale fallback metadata found; T3 started.
- 2026-11-19 — T3 DONE: AUDIT.md written with cited, prioritized recommendations; all 13 local evidence links resolve; T4 started.
- 2026-11-19 — T4 DONE: 64/64 tests passed, TypeScript passed, installed CLI is 2.1.321 (latest 2.1.328); T5 started.
- 2026-11-19 — T5 DONE: independent review incorporated; final audit and upgrade sequence verified; T6 started.
- 2026-11-19 — T6 DONE: plan reconciliation passed, final TypeScript check passed, and git status shows only the new .plan/ audit artifacts; plan closed DONE.
