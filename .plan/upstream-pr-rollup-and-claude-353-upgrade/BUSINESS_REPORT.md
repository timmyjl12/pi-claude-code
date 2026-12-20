# 8. Business Report

## Problem
The Claude Code provider extension had not synced upstream community fixes or upgraded the underlying Claude Code runtime for 19+ releases, leaving known session-wedging edge cases, wasted reasoning tokens on multi-step tool turns, slow Windows startup probing, and an outdated local CLI.

## Proposed solutions
- Option A: Upgrade the local CLI only — fast, but leaves known session failures and slow Windows startup unresolved.
- Option B: Adopt all verified reliability, performance, and protocol fixes alongside upgrading to Claude Code 2.1.353 — recommended and shipped.
- Option C: Also pull experimental feature additions (named profiles, server compaction, background pre-warming) — higher risk and complexity than needed.

## Success metrics
- Baseline: 98/98 automated tests passing on v0.1.10 and Claude Code 2.1.334.
- Target: Zero regressions, full new regression coverage, clean independent review, and live verification on Claude Code 2.1.353 — **achieved**: 113/113 automated tests passing on v0.1.11, follow-up review Approved, 13/13 live model routes mapped, and a live high-effort smoke turn succeeded on Claude Code 2.1.353.

## Outcome
- Local Claude Code CLI upgraded from 2.1.334 to 2.1.353 and verified end-to-end.
- Extension updated to v0.1.11 with verified reliability, replay-alignment, thinking-preservation, Windows startup performance, networking, billing-guard, and refusal-diagnostic improvements.

## What does not change
- Subscription authentication remains owned exclusively by the local unmodified Claude Code CLI; no credentials are stored or transmitted by the extension.
- Existing safeguards (usage-credit blocking, cache breakpoint capping, subagent isolation, Windows process cleanup, and tool-name aliasing) remain intact.
