# 8. Business Report

## Problem
- On Windows shutdown or wrapper exit, `pi-claude-code` could race process-tree termination against temp-directory cleanup or leave helper MCP child processes running.

## What shipped
- Released `v0.1.5` with explicit `System32\taskkill.exe` resolution, `"close"`-based child tracking, awaitable process-tree teardown, and regression test coverage.

## Success metrics
- Automated quality gate — target 100% pass -> achieved (`tsc` 0 errors, 88/88 tests passed) on `2026-12-04`.

## Decisions requested
- None (approved and pushed to git remote).

## What does not change
- Provider auth, model catalog, streaming/replay behavior, and billing safeguards remain unchanged.
