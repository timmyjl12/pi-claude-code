# 1. Problem

## Origin
- Requested by: user on 2026-11-25 — "commit and tag and push before we begin so we have a good baseline of where we were. pull the upstream pi-claude-code and pull in the upgrades, but keep our new additions and patches because they make it more robust. also make sure the claude code sdk is up to date and claude code itself is up to date and make sure we are compliant and have the latest upgrades if needed. again, stability is the most important as it works great now."
- Business driver: stability, compatibility, and safe maintenance of a working provider.

## Symptom
- No failure is currently reported. This is preventive maintenance: upstream and Claude package versions must be checked without weakening the working local implementation.

## Evidence
- `upstream/main` is `d5b5e04c314d3452d357174d16d10dda34daa2d2`; merge-base with local HEAD is the same commit and there are zero upstream-only commits.
- Local HEAD was `609ec735ce1a4107da2a4e26c05852d933642597`, clean and already aligned with `origin/local-patches`.
- Baseline tag `v0.1.2` was created and pushed at that commit.
- Pre-change validation: 81/81 tests passed, TypeScript passed, and npm audit reported zero vulnerabilities.
- Installed Claude Code was 2.1.330; npm latest was 2.1.332. Latest Claude Agent SDK was 0.3.332 and declares `claudeCodeVersion: 2.1.332`.
- The extension imports neither Claude SDK; it launches the Claude Code executable and translates raw stream-json events.

## Root cause
No verified defect. The task is a version/compatibility refresh with explicit preservation of local patches.

## Misdiagnoses corrected
- "An upstream merge is required" — refuted by the zero-commit upstream gap.
- "The Agent SDK must be added or bumped" — the package is not imported; compatibility is verified against its published declarations instead of introducing a new runtime dependency.
