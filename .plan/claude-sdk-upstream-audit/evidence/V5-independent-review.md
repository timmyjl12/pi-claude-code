# Independent review and resolution

Reviewer: `reviewer` agent `6fab0ab2-8fef-47f`, completed 2026-11-19. Scope: verify AUDIT.md's cut-stream and fallback claims, not edit code.

## Review verdicts

- Confirmed the missing `text_end` is a real Pi stream-contract violation, with a trigger qualification: the successful `done` path requires a delivered stop reason. On the relay path, a cut stream with no `message_delta` leaves stop_reason null and already fails the turn instead of completing.
- Confirmed duplicate prevention requires removing blocks from the open collection at `content_block_stop`.
- Found that incomplete-tool protection only starts after an `input_json_delta`; a tool block cut before its first delta is not tracked by `AnthropicCapture`. The non-relay translator also has no open-tool rejection.
- Found the fallback issue affects cold, print/list, offline and pre-refresh paths. Static alias registration can route explicit `claude-sonnet-5` to current `sonnet` (5.5) and explicit Haiku 4.5 to current `haiku` (5.5).
- Found live thinking capabilities are not fully reflected in Pi's selector: Haiku 5.5 exposes `off` despite live `supportsThinkingOff: false`; Haiku 4.5 exposes effort levels despite no live effort support.
- Confirmed the upstream and no-direct-SDK-dependency conclusions remain correct.

## Follow-up verification by the main audit

The review was not accepted without reproduction:

- `V2-missing-tool-block-stop-repro.json`: `start`, `toolcall_start`, `done`; `toolcallEndCount=0`; `stopReason=toolUse`; `relayCaptureComplete=true`; `reproducedZeroDeltaOpenToolGap=true`.
- `V2-static-route-and-capability-check.json`: fresh-process explicit Sonnet 5 route is `sonnet` while live `sonnet` resolves to 5.5; explicit Haiku 4.5 route is `haiku` while live `haiku` resolves to 5.5; both misroute booleans are true.
- `V2-thinking-capability-check.json` (static-import rerun): Haiku 5.5 has `supportsDisabledThinkingDirect=false` and correct unset adaptive-low body, but Pi levels include `off`; Haiku 4.5 has no live effort support but Pi exposes minimal/low/medium/high and `buildExtraBody(..., {reasoning:"high"})` emits `output_config.effort="high"`.

## Resolution applied to AUDIT.md

- Broadened F1 to open text/thinking finalization plus open-tool rejection at `message_stop`, including the zero-delta case and non-relay path.
- Upgraded F2 from optional metadata cleanup to a pre-CLI-upgrade correctness fix for cold/offline explicit model routing.
- Added F3 for deriving Pi thinking levels/request effort behavior from live model capabilities.
- Retained the conservative behavior for missing stop_reason/message_delta; it is documented rather than mislabeled as a successful cut-stream completion.
