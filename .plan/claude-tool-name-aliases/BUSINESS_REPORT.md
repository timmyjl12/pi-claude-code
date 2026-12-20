# Business Report — Claude Code tool-name fix

## What happened
When certain add-on tools with long names (for example an Onshape CAD documentation search) were switched on, every request to Claude through the Claude Code connection failed immediately.

## What changed
Long tool names are now shortened automatically for Claude and translated back, so every add-on tool works with Claude.

## Results
- Failing requests caused by long tool names: every request in the affected session → **0** after the fix (live test, 2026-12-16).
- Automated checks: **98 of 98 passing**.

## What does not change
Tools with normal-length names behave exactly as before. The separate failure seen with other AI providers in the same session (a damaged screenshot stored in the conversation) is not fixed by this change.

## Decision requested
None. Publishing to npm needs the owner's two-factor sign-in.
