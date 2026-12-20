# 9. Behavior Delta

## Added Requirements

- Requirement: Complete cut text/thinking streams — WHEN message_stop arrives with a stop reason and an open text or thinking block THEN the provider SHALL emit exactly one authoritative end event for that block before done, with no duplicate if content_block_stop already closed it (verified by T3/T5).
- Requirement: Reject incomplete tool streams — WHEN message_stop arrives while any tool_use block is open, including before its first input delta and on the non-relay path, THEN the provider SHALL report an error rather than done/toolcall_end (verified by T3/T5).
- Requirement: Exact explicit model routing — WHEN an explicit model ID is selected before/without live discovery THEN the provider SHALL send that exact model ID; WHEN an alias is selected THEN it SHALL resolve to its current target without overwriting an exact route regardless of discovery order (verified by T4/T5).
- Requirement: Live thinking capabilities — WHEN live discovery constrains thinking-off or effort support THEN Pi's selectable levels and request body SHALL honor it; explicit adaptive reasoning on a non-adaptive model SHALL fail clearly instead of emitting unsupported effort (verified by T4/T5).
- Requirement: Current Claude executable — WHEN cutover completes THEN global claude SHALL report 2.1.328 and real no-completion discovery SHALL succeed (verified by T6).

## Modified Requirements
None; the prior audit explicitly made no behavior changes.

## Removed Requirements
None.
