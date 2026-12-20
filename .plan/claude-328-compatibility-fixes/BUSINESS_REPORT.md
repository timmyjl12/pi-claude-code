# 8. Business Report

## Problem
The provider worked in normal tests, but the audit proved interrupted-stream errors, cold/offline model-selection problems, and thinking-control mismatches. Claude Code was seven patch releases behind. The user approved fixing these issues and upgrading.

## Delivered solution
The targeted fixes are complete. Interrupted text and reasoning now finish cleanly, incomplete tool calls fail instead of executing, exact model choices and 1M variants remain stable, and thinking controls match the live model's capabilities. The independent reviewer approved the result, and Claude Code is now updated without changing the provider architecture.

## Success metrics
- New regression checks — baseline failing → **all passing** on 2026-11-19 — source: targeted and full test logs.
- Complete test suite — baseline 64/64 → **81/81 passing, plus type checking** on 2026-11-19 — source: final full test run.
- Independent review — initial blockers → **SHIP, no remaining blocker** on 2026-11-19 — source: final reviewer verdict.
- Claude command — baseline 2.1.321 → **2.1.328, with 14 exact live model routes and existing Max login verified** on 2026-11-19 — source: version, discovery, and sanitized auth status.

## Decisions requested
- Implementation and CLI upgrade: **completed**.
- Authenticated completion smoke: remains excluded unless separately requested; no paid completion was used.

## What does not change
- The raw Claude CLI architecture, authentication ownership, subscription model, and upstream branch remain unchanged.
- No package release, commit, push, or SDK migration was performed.
