# 8. Business Report

## Problem
The Claude Code integration is working and must stay that way while upstream and Claude tooling are checked for newer releases.

## Proposed solutions
- Option 1: Upgrade everything without comparison — fast, but risks changing working behavior.
- Option 2: Verify each new contract, keep only necessary changes, and test before release — recommended.
- Option 3: Make no changes — safest today, but leaves version drift unmanaged.

## Success metrics
- Baseline: 81 automated tests passing, zero known dependency vulnerabilities, clean published baseline.
- Target: same or better test result on the latest Claude Code executable, with no loss of existing robustness fixes — achieved: 81/81 post-cutover automated tests on Pi 1.6.1, plus 14/14 exact live routes and a successful provider smoke turn on Claude Code 2.1.332.
- Rollback: previous executable and baseline tag remain available.

## Decisions requested
- Approve the evidence-first refresh approach (Y/N) — approved by the user on 2026-11-25 and completed.

## Outcome
- Baseline tag `v0.1.2` and integration commit `c16bea5` are pushed.
- Pi 1.6.1, Claude Code 2.1.332, 81/81 tests, zero audit vulnerabilities, 14/14 live routes, and a successful smoke turn are verified.

## What does not change
- The provider's working architecture, local robustness patches, and package identity remain intact unless a tested compatibility issue requires a narrow change.
- The end user signs into the unmodified Claude Code binary with their own subscription; the extension does not read, store, intermediate, or resell credentials or usage.
- Local personal end-user execution has a documented policy basis. Public third-party distribution still requires separate confirmation for authentication restrictions, subscription routing, and the `pi-claude-code` name; this refresh does not change them.
