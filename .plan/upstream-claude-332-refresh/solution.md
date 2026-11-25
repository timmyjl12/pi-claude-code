# 2. Impact & Scope

## Data surfaces affected
- [ ] Git baseline/history — `local-patches`, annotated `v0.1.2`, and final integration commit/push.
- [x] Upstream relationship — fetch and prove whether `upstream/main` adds commits.
- [x] Claude protocol compatibility — source/tests only if exact latest-package evidence requires a change.
- [x] Dependency/compliance metadata — package manifests only if an actual dependency or compatibility requirement changes.
- [x] npm-global `@anthropic-ai/claude-code` — pinned latest non-prerelease executable.
- [ ] `.plan/upstream-claude-332-refresh/` — decision and verification record.

## Consumers
Pi users of the Claude Code provider, including model discovery, normal turns, tool calls, thinking controls, and Windows process launching.

## Severity & blast radius
Low when no upstream changes exist; potentially high if a blind CLI or dependency upgrade changes protocol behavior. Validation gates limit the blast radius.

## Non-goals
- No provider rewrite or migration to the Claude Agent SDK.
- No npm publication or package version bump unless release work is separately approved.
- No removal of local robustness patches.
- No broad upgrade of unrelated tools or TypeScript major versions.

# 3. Solution

## Decision & rationale
Use an audit-first, minimal-delta path: preserve the tagged baseline, fetch upstream, compare exact latest SDK/CLI contracts, patch only demonstrated incompatibilities, run the full suite and real CLI discovery/smoke checks, then commit and push. This directly serves the user's stability priority.

## Options considered
- A. Audit-first minimal compatibility refresh — pro: preserves working behavior and limits rollback; con: requires explicit evidence collection.
- B. Blindly merge/upgrade everything — pro: fast; con: may overwrite local patches or introduce unneeded runtime dependencies.
- C. Leave versions frozen — pro: no immediate change risk; con: does not satisfy the requested latest-version/compliance check.

## Design
- Baseline: `v0.1.2` points to the already-pushed validated 0.1.2 commit.
- Upstream: merge only if upstream-only commits exist; otherwise record the no-op result.
- SDK: verify latest declarations/changelog against the raw protocol; do not add an unused SDK dependency.
- CLI: upgrade only to a published non-prerelease version, after local checks pass; verify version, auth, no-completion discovery, and one minimal completion.
- Integration: preserve all existing source/test behavior unless a focused regression proves a required change.

## Risks & rollback
- Latest CLI protocol drift — likelihood M, impact H — mitigation: exact package audit, full tests, discovery and smoke turn; rollback with `npm install -g @anthropic-ai/claude-code@2.1.330`.
- Unnecessary dependency churn — likelihood M, impact M — mitigation: no new SDK dependency; retain zero-vulnerability audit and current package scope.
- Local patch loss — likelihood L, impact H — mitigation: baseline tag, explicit upstream ancestry check, final diff review.
- Rollback: revert the integration commit if needed and reinstall Claude Code 2.1.330; baseline tag remains immutable.

## Approval status
- User approved the requested refresh and stability-first approach on 2026-11-25.
- Compliance review on 2026-11-25 confirmed the local personal end-user basis: unmodified published Claude Code and user-owned login through Claude Code. Public distribution remains subject to separate confirmation for authentication restrictions, subscription routing, and the `pi-claude-code` name; this refresh changes none of them.
