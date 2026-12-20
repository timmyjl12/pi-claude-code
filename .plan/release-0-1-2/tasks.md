# 4. Tasks

## Discover
- [x] T1 — Verify release scope, remote state, and patch version choice (Discover, DONE, V1: evidence/V1-ahead-behind.txt, evidence/V1-untracked.txt)
- [x] T2 — Bump package metadata to 0.1.2 and run npm pack dry-run (Build, DONE, V2: evidence/V2-version.diff, evidence/V2-pack-validation.json)

## Validate
- [x] T3 — Run full validation and review the staged release (Validate, DONE, V3: evidence/V3-npm-test.txt, evidence/V3-npm-check.txt, evidence/V3-staged-validation.json)

## Cutover
- [x] T4 — Create the release commit (Cutover, DONE, V4: evidence/V4-commit-hash.txt)
- [x] T5 — Push local-patches and verify remote alignment (Cutover, DONE, V5: evidence/V5-push.txt, evidence/V5-ahead-behind.txt)

## Cleanup
- [x] T6 — Reconcile release evidence and close the plan (Cleanup, DONE, V6: evidence/V6-release-reconciliation.json)

## Task changelog
- 2026-11-19 — Release plan activated; T1 started.
- 2026-11-19 — T1 DONE: origin/local-patches aligned 0/0; patch 0.1.2 selected; excluded SDK artifacts absent; T2 started.
- 2026-11-19 — T2 DONE: both metadata files are 0.1.2; pack dry-run has exactly the 15 intended files; T3 started.
- 2026-11-19 — T3 DONE: 81/81 tests, TypeScript, whitespace/scope/secret checks, and staged review passed; T4 commit started.
- 2026-11-19 — T4 DONE: release commit 520ee62 created; T5 push started.
- 2026-11-19 — T5 DONE: release commit pushed; local/remote aligned 0/0; T6 reconciliation started.
- 2026-11-19 — T6 DONE: release evidence reconciled; plan closed DONE and documentation closure commit prepared.
