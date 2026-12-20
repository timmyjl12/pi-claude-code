# 5. Verification & Acceptance

## Commands & expected results
- V1: `npm run check; npm test` -> tsc 0 errors, 98/98 tests pass (`evidence/V1-check-and-test.txt`)
- V2: `$env:PROBE_OUT=…; node --import jiti/register evidence/live-probe.ts` against real Claude Code 2.1.334 -> both probes `stopReason: toolUse`, `mappedBack: true` (`evidence/V2-live-probe.txt`)

## Live-validation gaps
- The original Onshape session was not replayed; it also carries the unrelated corrupt-image history and must be rewound/branched before line 1439 or restarted.

## Post-launch watch
- After `/reload`, confirm Claude Code sessions that load radius/Onshape tools via `tool_search` no longer error — owner: user.

# 6. Context
- Prior plan: `.plan/pi-1-10-0-upgrade-and-bug-hunt/` (v0.1.8); v0.1.9 flattened image-bearing error tool results.
- MCP exposure: onshape-fs/onshape-metadata are `exposure: "codemode"` in `~/.pi/agent/mcp.json`, yet were surfaced as direct tools via `tool_search` in the failing session.

# 7. Changelog
- `2026-12-16` — Fixed over-long tool names with deterministic aliases, verified (98/98, tsc, review, live probe), released `v0.1.10` — coding assistant
