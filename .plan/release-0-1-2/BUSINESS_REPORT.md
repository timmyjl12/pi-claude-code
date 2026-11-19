# 8. Business Report

## Problem
The compatibility fixes are complete but not yet available as a distinct npm release. The user wants to publish them.

## Proposed solutions
- Patch release 0.1.2, committed and pushed for the user to publish — effort: minutes; reversible: yes; recommended.
- Minor release 0.2.0 — effort: minutes; reversible: yes but unnecessary for bug fixes.
- No release — effort: none; leaves fixes unavailable as a versioned package.

## Success metrics
- Package version — baseline 0.1.1 → target 0.1.2 by 2026-11-19 — source: metadata and pack dry-run.
- Validation — baseline 81/81 → target 81/81 and typecheck passing by 2026-11-19 — source: final logs.
- Git publication — baseline uncommitted → target one reviewed commit pushed with local/remote aligned by 2026-11-19 — source: git log/status.

## Decisions requested
- Commit, patch bump, and push approved (Y).
- Actual npm publish remains with the user and is not performed here.

## What does not change
- The provider architecture, supported subscription model, and validated behavior do not change during release mechanics.
