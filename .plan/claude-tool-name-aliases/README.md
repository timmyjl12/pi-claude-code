# claude-tool-name-aliases

**Plan name:** `claude-tool-name-aliases`
**Status:** `DONE`
**Created:** `2026-12-16` — Claude Code rejected every request when any Pi tool name exceeded 50 characters
**Owner:** coding assistant
**Last updated:** `2026-12-16`

pi-claude-code failed every request ("Claude Code tool names must be unique ASCII identifiers of at most 50 characters") once a 51-character MCP tool (`mcp__onshape_fs__search_featurescript_documentation`) was loaded through `tool_search`. The limit was stricter than Anthropic's 64-character native-name rule. Pi tool names now pass through unchanged up to 55 characters (64 − `mcp__pi__`), and longer or non-ASCII names get a deterministic `<head>_<sha256-8>` alias that maps back to the Pi name. Verified with 98/98 tests, typecheck, independent review, and a live Claude Code probe. Released as `v0.1.10`.

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-16 — created `ACTIVE` from a session failure report; root cause verified; option 2 (aliases) approved by user
- 2026-12-16 — closed `DONE`: tests, review and live probe passed; bumped `0.1.9` -> `0.1.10`, committed, tagged `v0.1.10`, pushed `origin/local-patches`
