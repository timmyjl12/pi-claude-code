# Independent review — 2026-11-19

Reviewer: second_opinion agent 447ab9a1-2828-4f2 (openai-codex/gpt-6.2-sol). Verdict: **NO-SHIP for CLI upgrade yet**. The first reviewer (52f5855d-2373-46a) failed on quota and produced no review.

## Findings to verify and address

1. Alias-only discovery can still bind an exact model ID to a moving alias, especially a row without resolvedModel. Add alias-only and retargeting regressions; pin exact IDs independently of explicit-row presence/order.
2. Selector filtering does not stop direct unsupported effort requests, and unset adaptive-low can conflict with the supported set. Unify live effort policy for selector/body and cover adaptive:false plus effort:true.
3. A content_block_stop after message_stop can clear the tool-open state before finish. Record the violation at message_stop, prevent late toolcall_end/done, and make relay errors distinguish incomplete tool calls from a missing message_stop. Add late-stop, mixed-block, and normal relay tool coverage.

The reviewer found no ordinary ordered stream regression by inspection. Existing evidence remains 72/72 tests and TypeScript passing. These findings open T8; the global CLI upgrade remains paused until they are reproduced, fixed, and revalidated.
