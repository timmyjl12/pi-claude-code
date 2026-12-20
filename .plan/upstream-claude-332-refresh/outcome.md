# 10. Outcome

Entries are added as each task verification completes.

## T1 — Verify clean baseline, create and push annotated `v0.1.2`
The branch was clean and already pushed at `609ec735ce1a4107da2a4e26c05852d933642597`; no empty commit was needed. Annotated `v0.1.2` was created at that commit and pushed to origin.
_Captured: 2026-11-25 · verification: V1, baseline tag push and `git show --no-patch --decorate --tags HEAD`_

## T2 — Fetch upstream and prove the exact upstream/local divergence
Upstream fetched successfully at `d5b5e04c314d3452d357174d16d10dda34daa2d2`, exactly the existing merge-base. There are zero upstream-only commits, so an upstream merge would be a no-op and all upstream improvements are already retained.
_Captured: 2026-11-25 · verification: V2, `git merge-base` and left-right commit comparison_

## T3 — Audit latest Agent SDK and Claude Code contracts and compliance metadata
Agent SDK 0.3.332 and Claude Code 2.1.332 retain the provider-relevant stream/model/result contracts; the checksum-verified Windows binary authenticated and mapped all 14 live routes exactly. The compliance review found a local personal end-user basis under the policy's express exception for the unmodified published binary and user-owned Claude Code login, while recording separate public-distribution caveats for authentication restrictions, subscription routing, and package naming.
_Captured: 2026-11-25 · verification: V3, evidence/V3-live-discovery.json, evidence/V3-sdk-changelog.md, evidence/V3-compliance-analysis.md_

## T4 — Apply only evidence-backed compatibility or dependency changes
Refreshed the Pi development baseline from 1.5.2 to 1.6.1 and Node typings from 22.19.0 to 22.20.7. No provider source change was required because the latest SDK/CLI contracts and live discovery remained compatible; TypeScript stayed on 5.9.3 to avoid a major-version stability risk.
_Captured: 2026-11-25 · verification: V4, evidence/V4-change.diff_

## T5 — Run full tests, typecheck, audit, packaging check, and focused latest-version regressions
All 81 tests passed against Pi 1.6.1, TypeScript passed, npm audit reported zero vulnerabilities, the package dry-run contained exactly 15 intended files, and `git diff --check` passed. No provider regression or new compatibility patch was indicated.
_Captured: 2026-11-25 · verification: V5, evidence/V5-validation.txt_

## T6 — Upgrade global Claude Code, verify auth/discovery, and run one minimal smoke completion
Global Claude Code upgraded from 2.1.330 to 2.1.332 and retained the authenticated Max subscription. Real discovery mapped all 14 routes exactly, a provider-level Haiku 5.5 smoke turn returned `OK` with `end_turn`/`message_stop` and a successful result, and the post-cutover rerun passed all 81 tests plus TypeScript.
_Captured: 2026-11-25 · verification: V6, evidence/V6-cli-cutover.txt, evidence/V6-postcutover-validation.txt_

## T7 — Review final diff, reconcile plan evidence, commit and push the integrated result
Independent review findings were resolved, final staged checks passed, and integration commit `c16bea50ea6c4313b436f4ebbbf76e7825ff04a8` was pushed to `origin/local-patches`. Local and remote heads match, baseline tag `v0.1.2` remains immutable, upstream still has zero missing commits, and the plan is closed DONE.
_Captured: 2026-11-25 · verification: V7, evidence/V7-final-git.txt, evidence/V7-final-reconciliation.json_
