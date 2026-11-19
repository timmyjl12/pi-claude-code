# 2. Impact & Scope

## Data surfaces affected
- [x] package.json and package-lock.json — patch version 0.1.1 to 0.1.2.
- [x] Five source and five test files from the completed compatibility implementation.
- [x] .plan/ text records and evidence; large extracted SDK directories remain local-only.
- [x] origin/local-patches — release commit and documentation closure commit pushed.

## Consumers
- Users installing @timmyjl12/pi-claude-code from npm.

## Severity & blast radius
- Low release mechanics risk; compatibility code is already validated. Package contents and version must be checked before push.

## Non-goals
- No npm publish, tag, GitHub release, upstream PR, dependency upgrade, or architecture change.
- No authenticated model completion.

# 3. Solution

## Decision & rationale
Use patch version 0.1.2 for backward-compatible bug fixes. Validate and dry-run the package, stage only intended files, inspect the staged diff, create one release commit, and push local-patches.

## Options considered
- A. Patch 0.1.2 — pro: matches backward-compatible fixes; con: none material.
- B. Minor 0.2.0 — pro: could highlight new model support; con: overstates a bug-fix release with no intentional API feature/break.
- C. No version bump — pro: none; con: npm cannot publish the same version and users would not receive a distinct release.

## Design
- Version fields match in package.json and package-lock.json.
- npm pack dry-run includes only src, README.md, ARCHITECTURE.md, LICENSE and package metadata.
- Staged diff contains only intended source/tests/package metadata and .plan records; no SDK archives or extracted packages.
- Push updates origin/local-patches and local/remote heads match afterward.

## Risks & rollback
- Accidental artifacts or secrets — likelihood L, impact H — mitigation: path allowlist, staged diff review, and package dry-run.
- Remote moved — likelihood L, impact M — mitigation: fetch and check ahead/behind before commit/push; stop rather than force.
- Validation regression — likelihood L, impact M — mitigation: rerun all 81 tests and TypeScript before commit.
- Rollback: reset the local release commit if not pushed; if pushed, revert it without force-push and bump a later patch if needed.

## Approval status
- User approved commit, version bump, and push on 2026-11-19. Actual npm publish remains unapproved and is not performed.
