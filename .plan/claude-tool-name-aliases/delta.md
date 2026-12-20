# 9. Behavior Delta

## Modified Requirements
- **Tool name acceptance.** WAS: any Pi tool name over 50 characters or with non `[A-Za-z0-9_-]` characters failed the entire Claude Code request. NOW: WHEN a Pi tool name is a valid identifier of ≤55 characters THEN Claude sees `mcp__pi__<name>` unchanged; WHEN it is longer or contains other characters THEN Claude sees a deterministic alias of ≤64 total characters, and the request succeeds. (V1: `aliases tool names…`, `prepareTools accepts long names…`; V2 live probe)
- **Tool call mapping.** WHEN Claude calls an aliased tool THEN Pi receives a `toolCall` with the original Pi tool name, both while streaming and in the final message. (V1: `maps an aliased over-long tool name back to the Pi tool`; V2)
- **Replay and native tool changes.** WHEN history contains calls to, or additions/removals of, an aliased tool THEN replay frames and `tool_addition`/`tool_removal` references use the same alias. (V1: `aliased names flow through replay frames…`)
- **Duplicates.** WHEN two tools share a name, or two names produce the same native name, THEN the request fails with an error naming the tools. (V1)

## Removed Requirements
- The 50-character cap. Reason: stricter than Anthropic's 64-character rule and broke legal MCP tools. Migration: none; existing names map identically.
