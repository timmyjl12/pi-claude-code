# 1. Problem

## Origin
- Requested by user on 2026-11-19: "commit and push and bump our npm version so I can publish"
- Driver: distribute the verified Claude Code 2.1.328 compatibility fixes.

## Symptom
The source and tests are fixed and global Claude Code is 2.1.328, but package metadata remains 0.1.1 and changes are uncommitted/unpushed.

## Evidence
- package.json and package-lock.json version 0.1.1.
- Implementation validation: 81/81 tests and TypeScript passing; independent SHIP; live 2.1.328 discovery and Max auth verified.
- Working tree has ten intended source/test modifications plus .plan records.

## Root cause
Release mechanics, not a code defect: version metadata and git publication remain after implementation.

## Misdiagnoses corrected
- No npm publish was requested; the user wants to publish themselves. Prepare and push only.
