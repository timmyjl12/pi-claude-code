# 1. Problem

## Origin & driver
User report (2026-12-16): `Error: Claude Code tool names must be unique ASCII identifiers of at most 50 characters`.

## Symptom
In session `2026-12-15T23-01-58-075Z_01a27bf0…` (solidcraft workspace) every `claude-code`/`claude-opus-5-5` request failed 11 times in 1–2 ms with zero tokens.

## Evidence
- `src/transcript.ts:314` (pre-fix): `/^[A-Za-z0-9_-]{1,50}$/` check throws for the whole request if any tool name fails.
- Session line 1126 (2026-12-16T15:06:55Z): `tool_search` "onshape document create import" added 15 tools at line 1128, including `mcp__onshape_fs__search_featurescript_documentation` (51 chars). All 11 failures follow it.
- Other installed MCP names that would fail if surfaced directly: `mcp__radius__billing_membershipPaymentMethodSessions_create` (59), `…organizations_artifactVisibilityPolicy_update` (58), `…billing_membershipCheckoutSessions_create` (54), `…organizations_artifactTtlPolicy_update` (51).
- Pi tools are exposed to Claude as `mcp__pi__<name>` (`TOOL_PREFIX`, 9 chars); Anthropic tool names allow `^[a-zA-Z0-9_-]{1,64}$`, so 55 chars is the real pass-through limit (confirmed live, `evidence/V2-live-probe.txt`).

## Root cause (verified)
A hard 50-character cap in `prepareTools()` with no aliasing path; the native→Pi mapping was pure prefix stripping, so names could not be shortened.

## Misdiagnoses corrected
- "This happened with all providers, so it's an MCP problem": the same session's meta / neuralwatt / agy failures were a **different** bug — a truncated PNG (IDAT declares 8192 bytes, 7497 present, no IEND) in a codemode tool result at session line 1439, produced by a browsermcp `eval` script whose base64 text was cut short and passed to `image()`. It is replayed in history to every provider. Out of scope here; not an Onshape or pi-claude-code defect.
- "Onshape MCP is broken": a 51-char MCP tool name is legal; Onshape only exposed the over-strict provider cap.
