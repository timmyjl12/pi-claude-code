# 1. Problem

## Origin
- Requested by user on 2026-11-19: "Our version has been working perfect. Just check upstream to make sure we are not missing any improvements or upgrades. also verify our pi-claude-code against the latest claude sdk to make sure we are up to date"
- Driver: risk reduction and maintenance confidence.

## Symptom
No user-visible failure was reported. During the audit, synthetic latest-protocol cut streams completed without required text/tool end events, including an incomplete zero-delta tool call accepted as `toolUse`. Fresh-process checks also showed explicit older models routed to aliases that now mean newer models, and live thinking capabilities not fully reflected in Pi's selector.

## Evidence
- Local HEAD: f7f46d1d28b2d1bc93556985098a632ceadafe71, Release 0.1.1.
- package.json: local package @timmyjl12/pi-claude-code 0.1.1; no direct Claude SDK dependency, so the CLI/protocol boundary must be inspected.
- npm registry on 2026-11-19: @anthropic-ai/claude-agent-sdk latest 0.3.328; @anthropic-ai/claude-code latest 2.1.328; @anthropic-ai/sdk latest 1.10.0.
- evidence/V2-missing-content-block-stop-repro.json — event sequence `start`, `text_start`, `text_delta`, `done`; `textEndCount=0`; relay capture accepted the same documented cut-stream shape.
- evidence/V2-live-latest-discovery.json and V2-live-latest-mapped-models.json — 14 routes from actual CLI 2.1.328 discovery all mapped, including Sonnet 5.5 and Haiku 5.5.
- src/stream.ts:148-182 and :277 — no `message_stop` finalizer closes open text/thinking blocks; `stopBlock` only runs on `content_block_stop`.
- src/turn-relay.ts:86-87 — completion requires stop_reason and no pending tool argument deltas, but does not require a text `content_block_stop`.
- src/model-catalog.ts:32-101, :199, :214-218 — fallback registration stores moving aliases as routes for explicit model IDs; fresh-process Sonnet 5 and Haiku 4.5 route to aliases that CLI 2.1.328 resolves to 5.5.
- evidence/V2-missing-tool-block-stop-repro.json — zero-delta tool block accepted with `done`, no `toolcall_end`, and relay capture complete.
- evidence/V2-static-route-and-capability-check.json — both explicit-model misroute booleans are true.
- evidence/V2-thinking-capability-check.json — Haiku 5.5 exposes off despite live false; Haiku 4.5 exposes/sends effort despite no live effort capability.

## Root cause
`EventTranslator.event()` handles `content_block_stop` but has no `message_stop` case, and still-open non-tool blocks are not closed at turn end. Tool completeness is only tracked after an input delta, so a zero-delta open tool block is also accepted. Agent SDK 0.3.290+ documents that a cut stream may omit `content_block_stop` before `message_stop`, requiring text/thinking finalization and tool rejection.

Static fallback registration stores `info.value` aliases as routes for explicit resolved model IDs. This binds exact older models to aliases that can move to newer models before live discovery repairs the map. Separately, built-in model `thinkingLevelMap` metadata is copied without applying live `supportsThinkingOff`/effort capabilities, so Pi's selector and request options can contradict the CLI catalog.

## Misdiagnoses corrected
- Initial state: no defect was asserted. The audit-only cut-stream reproduction then verified one narrow finalization gap despite normal turns working.
- The Claude Agent SDK package, Claude Code CLI package and Anthropic Messages SDK are related but distinct versioned artifacts; this provider uses the CLI/raw JSON protocol and has no SDK dependency to bump.
- Initially, pending-argument tracking appeared to reject every incomplete tool call. The zero-delta reproduction disproved that: only tool blocks with at least one input delta are tracked, and the non-relay translator has no open-tool check.
