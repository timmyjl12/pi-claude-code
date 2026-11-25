# Independent review — 2026-11-25

## Initial verdict

**Incorrect — fix before commit/push.** Dependency and cutover work were verified clean, but the review identified three documentation/evidence issues.

## Findings and resolutions

1. **Compliance conclusion was overbroad.** The record did not distinguish local personal end-user execution from public third-party distribution and omitted policy tensions around authentication restrictions, subscription routing, and the package name.
   - Resolution: `V3-compliance-analysis.md` now documents the local end-user basis and explicit public-distribution caveats. Mirrored summary text was narrowed. No code or policy behavior changed.
2. **Test claim was imprecise.** The business report said `81/81 on Claude Code 2.1.332` although the first suite run preceded the global CLI upgrade and used deterministic test executables.
   - Resolution: wording now separates `81/81` automated tests on Pi 1.6.1 from real 2.1.332 discovery/smoke. The full suite and typecheck were also rerun after cutover in `V6-postcutover-validation.txt`.
3. **T7 closure evidence was intentionally pending.** The first commit leaves T7 in progress; the post-push closure commit creates `V7-final-git.txt`, marks T7 DONE, ticks remaining scope, and closes the plan.
   - Resolution: retained the two-commit closure pattern and regenerated staged-file evidence after final edits.

## Non-blocking cleanup

- The full Claude Code changelog was trimmed to the relevant `2.1.329`–`2.1.332` sections.
- The temporary extraction-path artifact remains as provenance only; no verification depends on that path.

## Verified clean

- Pi 1.6.1 dependency refresh has no production or provider-source churn.
- Upstream has zero missing commits.
- Agent SDK 0.3.332 changes are outside the provider's raw stream-json surface.
- 81/81 tests, TypeScript, zero npm audit vulnerabilities, and 15-file package dry-run pass.
- Claude Code 2.1.332 auth, 14/14 exact live routes, and provider smoke turn pass.

## Final disposition

All material findings were addressed before the integration commit. No code, dependency, or cutover blocker remains.
