# 5. Verification & Acceptance

## Commands & expected results
- V1: git fetch origin; git rev-list --left-right --count HEAD...@{u}; git status --short → intended baseline and no unsafe remote divergence.
- V2: npm version patch --no-git-tag-version; npm pack --dry-run → version 0.1.2 in both metadata files; package contains only intended publish files.
- V3: npm test; npm run check; git diff --cached --check; git diff --cached --stat; staged package diff → 81/81 and typecheck pass; no whitespace errors or unintended files; both versions 0.1.2.
- V4: git commit -m "fix: support Claude Code 2.1.328 and release 0.1.2" → one commit with reviewed contents.
- V5: git push origin local-patches; git rev-list --left-right --count HEAD...@{u}; git log -1 → push succeeds and ahead/behind is 0/0.
- V6: git status --short; plan reconciliation → clean intended state and release evidence complete.

## Regression evidence required
- Final 81/81 test and TypeScript logs.
- npm pack dry-run and staged file list/diff.
- Commit hash and push/remote alignment evidence.

## Live-validation gaps
- No actual npm publish or authenticated completion; the user will publish. Package contents are checked with npm pack --dry-run.

## Post-launch watch
- User's npm publish should report @timmyjl12/pi-claude-code@0.1.2. If installation or authenticated use fails, open a patch follow-up rather than republishing 0.1.2.

# 6. Context

## Files & symbols
- package.json/package-lock.json — scoped package and version metadata.
- .git/info/exclude — local-only exclusion of extracted SDK evidence directories; *.tgz is already ignored.

## Related docs & prior decisions
- ../claude-328-compatibility-fixes/README.md — completed implementation and SHIP verdict.
- ../claude-sdk-upstream-audit/AUDIT.md — upstream/SDK audit.

## Glossary
- Dry-run: inspect npm package contents without publishing.
- Patch release: backward-compatible bug-fix version increment.

## Open questions
- None; patch 0.1.2 selected from the backward-compatible change set.

# 7. Changelog
- 2026-11-19 — Release plan activated.
- 2026-11-19 — T1 verified remote/local alignment and clean release scope; T2 version bump started.
- 2026-11-19 — T2 verified 0.1.2 metadata and 15-file package dry-run; final validation/staging started.
- 2026-11-19 — T3 verified 81/81 tests, TypeScript, staged scope/whitespace/secrets, and package contents; T4 commit started.
- 2026-11-19 — T4 created release commit 520ee62; T5 push started.
- 2026-11-19 — T5 pushed release commit and verified local/remote alignment 0/0; T6 reconciliation started.
- 2026-11-19 — Plan DONE: release evidence reconciled and documentation closure commit prepared; actual npm publish remains with the user.
