# Third independent review — 2026-11-19

The reviewer confirmed the effort guards, moving default, and sticky relay rejection are resolved, but retained one blocker:

- Discovery strips [1m] from the published model ID even though a separate wire route is registered. streamClaudeCode routes by that published ID, so a selected 1M variant can launch as the base model. Existing route tests used literal strings rather than nativeModel(mapped.id).

T10 preserves variant IDs and capability keys and tests nativeModel(mapped.id) for base and variant discoveries in both orders before the final ship review and CLI upgrade.
