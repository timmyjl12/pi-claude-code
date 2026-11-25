# 4. Tasks

## Discover
- [x] T1 — Verify clean baseline, create and push annotated `v0.1.2` (Discover, DONE, V1: evidence/V1-baseline.txt)
- [x] T2 — Fetch upstream and prove the exact upstream/local divergence (Discover, DONE, V2: evidence/V2-upstream.txt)
- [x] T3 — Audit latest Agent SDK and Claude Code contracts and compliance metadata (Discover, DONE, V3: evidence/V3-live-discovery.json, evidence/V3-sdk-changelog.md, evidence/V3-compliance-analysis.md)

## Build
- [x] T4 — Apply only evidence-backed compatibility or dependency changes (Build, DONE, V4: evidence/V4-change.diff)

## Validate
- [x] T5 — Run full tests, typecheck, audit, packaging check, and focused latest-version regressions (Validate, DONE, V5: evidence/V5-validation.txt)

## Cutover
- [x] T6 — Upgrade global Claude Code, verify auth/discovery, and run one minimal smoke completion (Cutover, DONE, V6: evidence/V6-cli-cutover.txt, evidence/V6-postcutover-validation.txt)

## Cleanup
- [x] T7 — Review final diff, reconcile plan evidence, commit and push the integrated result (Cleanup, DONE, V7: evidence/V7-final-git.txt, evidence/V7-final-reconciliation.json)

## Task changelog
- 2026-11-25 — Baseline verified; `v0.1.2` created and pushed; T1 DONE.
- 2026-11-25 — Upstream fetched; zero upstream-only commits confirmed; T2 DONE, T3 started.
- 2026-11-25 — T3 DONE: SDK/CLI contracts compatible, 14/14 live routes exact, local end-user compliance basis documented, and public-distribution caveats recorded; T4 started.
- 2026-11-25 — T4 DONE: Pi dev dependencies refreshed to 1.6.1 and Node typings to 22.20.7; no provider source change required; T5 started.
- 2026-11-25 — T5 DONE: 81/81 tests, TypeScript, zero-vulnerability audit, 15-file pack dry-run, and diff check passed; T6 started.
- 2026-11-25 — T6 DONE: global Claude Code 2.1.332 authenticated, mapped 14/14 routes exactly, completed a successful provider-level smoke turn, and passed the post-cutover 81-test/typecheck rerun; T7 started.
- 2026-11-25 — T7 DONE: independent review findings resolved; integration commit c16bea5 pushed; remote aligned and plan closed DONE.
