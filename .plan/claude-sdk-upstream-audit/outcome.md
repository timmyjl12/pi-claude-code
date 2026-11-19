# 10. Outcome

Entries are added as each task verification completes.

## T1 — Capture local/upstream baselines and identify relevant upstream changes
Fetched upstream main at d5b5e04 and verified it is an ancestor of local HEAD f7f46d1. There are zero upstream-only commits and nine local commits ahead, so no upstream improvement is missing from the branch.
_Captured: 2026-11-19 · verification: V1, evidence/V1-upstream-gap.txt_

## T2 — Map the local Claude CLI protocol surface to the latest Agent SDK declarations and CLI metadata
Compared the raw protocol with Agent SDK 0.3.328, Messages SDK 1.10.0 and the actual Claude Code 2.1.328 executable. All discovery/worker flags were accepted and all 14 live-discovered model routes mapped, but an audit-only reproduction proved that a cut text stream can finish without text_end; the static fallback catalog also trails the live catalog.
_Captured: 2026-11-19 · verification: V2, evidence/V2-missing-content-block-stop-repro.json, evidence/V2-live-latest-mapped-models.json_

## T3 — Write evidence-backed findings and minimal recommendations
Wrote AUDIT.md with the clean upstream verdict, SDK/CLI compatibility matrix, one prioritized cut-stream fix, and optional fallback metadata cleanup. The report preserves the working provider and rejects an unnecessary merge or SDK rewrite; all 13 local evidence links resolve.
_Captured: 2026-11-19 · verification: V3, evidence/V3-audit-link-check.json_

## T4 — Run the existing test suite, TypeScript check, and local CLI version check
All 64 tests passed and `tsc --noEmit` completed without errors. The installed npm-global CLI is 2.1.321, seven patch releases behind the verified 2.1.328 baseline; no provider source or global CLI was changed.
_Captured: 2026-11-19 · verification: V4, evidence/V4-npm-test.txt, evidence/V4-npm-check.txt, evidence/V4-installed-cli-version.txt, evidence/V4-installed-cli-package.txt_

## T5 — Deliver the audit result and any recommended upgrade sequence
Independent review confirmed the initial findings and identified trigger qualifications plus zero-delta tool and model-capability edge cases; each material addition was reproduced before inclusion. Final AUDIT.md requires structural stream and model-routing/capability fixes before the npm-global CLI upgrade, retains the clean upstream verdict, and passed 25 evidence-link/content checks.
**Deviation from plan:** Review expanded read-only scope to Messages SDK 1.10.0 and Pi's event/model-runtime contracts to verify the findings; no additional implementation files were touched.
_Captured: 2026-11-19 · verification: V5, evidence/V5-final-audit-check.json, evidence/V5-independent-review.md_

## T6 — Reconcile evidence, repository status, and audit record
All four declared scope surfaces were ticked, required plan sections and final evidence reconciled, README/BUSINESS_REPORT were refreshed, and the final TypeScript check passed. Git reports no tracked provider changes—only the new .plan/ audit directory—and the plan is closed DONE.
_Captured: 2026-11-19 · verification: V6, evidence/V6-plan-reconciliation.json, evidence/V6-git-status.txt, evidence/V6-tracked-diff.txt, evidence/V6-npm-check.txt_
