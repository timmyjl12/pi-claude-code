# 2. Impact & Scope

## Surfaces touched
- `src/transcript.ts` — Pi→native naming (`prepareTools`, inert-MCP manifest, replay `tool_use` names, `tool_addition`/`tool_removal` references, native transcript lookup).
- `src/stream.ts` — native→Pi naming for streamed and final `tool_use` blocks.
- Tests: `tests/transcript.test.ts`, `tests/stream.test.ts`.

## Non-goals
- The truncated-image replay failure (pi core codemode `image()` / browsermcp script) — tracked separately.
- Changing MCP `exposure` settings in `~/.pi/agent/mcp.json`.

# 3. Solution

## Options
1. **Raise the cap to 55.** Fixes the 51-char Onshape tool; still fails on 58–59-char radius tools.
2. **Deterministic aliases (chosen).** Pass through valid names ≤55; alias the rest as `<sanitized head>_<sha256 8 hex>` and map back via the declared-tool set. Every name works; deterministic across turns so prompt caching and replay stay stable.
3. **Drop invalid tools with a warning.** Tools silently vanish — rejected.

## Design
- `nativeToolSuffix(name)` / `nativeToolName(name)` / `nativeToolNameMap(tools)` in `src/transcript.ts`.
- Manifest entries use the suffix, so the inert MCP server lists exactly the names Claude Code turns into `mcp__pi__<suffix>`.
- Reverse map built from `getDeclaredTools(context.messages)` (every tool ever declared), so history tool calls for later-removed tools still map back; undeclared names fall back to prefix stripping.
- `prepareTools` still rejects duplicate and empty names, and now also alias collisions, naming both tools.
- Unchanged for every currently working setup: names ≤50 produce identical native names and manifest, so continuation fingerprints do not change.

## Risks & rollback
- Risk: Claude Code itself might cap MCP names below 64 — disproved by the live probe (64-char native names accepted).
- Rollback: revert the release commit / reinstall `v0.1.9`.

## Approval
User approved option 2 on 2026-12-16.
