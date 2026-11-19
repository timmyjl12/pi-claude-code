# 8. Business Report

## Problem
The Claude provider remains healthy in normal use, and no upstream improvement is missing. The latest Claude platform checks did uncover three edge cases: interrupted streams can finish incorrectly, cold/offline startup can select a newer model than the explicit older model requested, and thinking controls can disagree with the live model's capabilities. The installed Claude command is also seven patch releases behind, but upgrading before the local fixes would expose the routing issue.

## Proposed solutions
- Option 1: Keep the current installation unchanged — effort: none; reversible: yes. Normal tests remain green, but the verified edge cases remain.
- Option 2: Apply the two local fix sets, then update Claude and run smoke checks — effort: hours; reversible: yes. This addresses stream completion and model routing/capabilities without changing the provider architecture.
- Option 3: Merge upstream or rewrite around the SDK — effort: high; reversible: yes but unnecessary. There is no upstream merge to make and no SDK dependency to migrate.
- Recommended path: option 2, with the fixes landing before the Claude update.

## Success metrics
- Upstream commits missing locally — baseline unknown → **0 confirmed** on 2026-11-19 — source: fetched Git history.
- Latest live models mapped — baseline unknown → **14 of 14** on 2026-11-19 — source: actual Claude 2.1.328 discovery.
- Existing regression checks — baseline unknown → **64 of 64 tests passed plus type checking** on 2026-11-19 — source: local validation.
- Follow-up acceptance — not yet implemented → exactly one end event for completed text/thinking, errors for incomplete tools, exact explicit model routing, and thinking options consistent with live capabilities — source: recommended regression checks.

## Decisions requested
- Approve the stream and model-routing/capability fixes (Y/N).
- After those fixes pass, approve updating the installed Claude command from 2.1.321 to 2.1.328 (Y/N).
- Approve one authenticated smoke turn and one tool-call turn after the update (Y/N).

## What does not change
- No provider source, global Claude installation, authentication, or user workflow was changed during this audit.
- No upstream merge or SDK rewrite is needed.
- No paid/authenticated model completion was used for the audit; live discovery did not request a completion.
