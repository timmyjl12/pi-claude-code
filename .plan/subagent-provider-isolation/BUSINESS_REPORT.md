# 8. Business Report

## Problem
- Background subagent sessions were re-registering `pi-claude-code` and tearing down the parent session warm Claude processes when evicted.

## What shipped
- Released `v0.1.7` isolating subagent child sessions (`PI_SUBAGENT_CHILD=1`) so children inherit the parent provider without duplicate registration or shutdown teardown, backed by regression test coverage.

## Success metrics
- Automated quality gate — target 100% pass -> achieved (`tsc` 0 errors, 91/91 tests passed) on `2026-12-08`.

## Decisions requested
- None (approved and pushed to `origin/local-patches`).

## What does not change
- Provider auth, model catalog, native replay, cache-control handling, and top-level shutdown cleanup remain unchanged.
