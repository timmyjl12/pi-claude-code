# 1. Problem

## Origin
- Requested by user on 2026-11-19: "fix/upgrade" following the completed upstream/Claude SDK audit.
- Driver: correctness and current Claude Code compatibility without unnecessary architecture churn.

## Symptom
- Cut streams can emit done without text/thinking end events; a zero-delta open tool call can be accepted as complete.
- Fresh/cold/offline model registration can route explicit Sonnet 5 or Haiku 4.5 through aliases that now resolve to 5.5.
- Haiku 5.5 exposes thinking off despite live support false; Haiku 4.5 exposes and emits effort despite no advertised adaptive/effort support.
- Installed CLI is 2.1.321 while the verified latest baseline is 2.1.328.

## Evidence
- ../claude-sdk-upstream-audit/evidence/V2-missing-content-block-stop-repro.json — done without text_end.
- ../claude-sdk-upstream-audit/evidence/V2-missing-tool-block-stop-repro.json — toolUse done without toolcall_end.
- ../claude-sdk-upstream-audit/evidence/V2-static-route-and-capability-check.json — both explicit-model misroutes true.
- ../claude-sdk-upstream-audit/evidence/V2-thinking-capability-check.json — selector/body capabilities disagree with live discovery.
- ../claude-sdk-upstream-audit/evidence/V4-npm-test.txt — baseline 64/64 tests pass.
- Installed npm-global @anthropic-ai/claude-code is 2.1.321.

## Root cause
- src/stream.ts does not track and finalize/reject every open block at message_stop; src/turn-relay.ts only tracks tool arguments after the first input delta.
- src/model-catalog.ts stores moving aliases as native routes for explicit fallback model IDs and copies built-in thinking maps without applying live capabilities.
- src/transcript.ts emits effort for any explicit reasoning value, even on non-adaptive models.

## Misdiagnoses corrected
- A snapshot-only model refresh would be insufficient: it would break again when aliases move. Fallback rows need exact native routes.
- Pending tool-argument deltas alone are insufficient: a tool block is incomplete from content_block_start until content_block_stop.
