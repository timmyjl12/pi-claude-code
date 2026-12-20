# upstream-pr-rollup-and-claude-353-upgrade

**Plan name:** `upstream-pr-rollup-and-claude-353-upgrade`
**Status:** `DONE`
**Created:** `2026-12-20` — Upstream audit of `earendil-works/pi-claude-code` open PRs/issues, `@anthropic-ai/claude-agent-sdk@0.3.353`, `@anthropic-ai/sdk@1.23.0`, and `@anthropic-ai/claude-code@2.1.353`
**Owner:** coding assistant
**Last updated:** `2026-12-20`

Audited upstream `earendil-works/pi-claude-code` (0 new merged commits on `main`, 40 open PRs, 20 open issues), Agent SDK `0.3.353`, Anthropic Messages SDK `1.23.0`, and Claude Code `2.1.333–2.1.353`. Shipped `v0.1.11` rolling up verified reliability, replay-alignment, Windows PATH performance, keep-alive networking, billing (`overageInUse`), and refusal-diagnostics fixes across `src/`, resolved all 7 findings from independent Opus code review (follow-up verdict: **Approved**), merged `local-patches` into `main`, upgraded local Claude Code CLI from `2.1.334` to `2.1.353`, and verified with `tsc --noEmit`, 113/113 automated tests, 13/13 live model routes, and a live high-effort 128k-budget smoke turn on `2.1.353`.

- [problem.md](problem.md) · [solution.md](solution.md) · [delta.md](delta.md) · [tasks.md](tasks.md) · [context.md](context.md) · [outcome.md](outcome.md) · [BUSINESS_REPORT.md](BUSINESS_REPORT.md) · [evidence/](evidence/)

## Status log
- 2026-12-20 — created `ACTIVE` after full upstream, SDK (`0.3.353` / `1.23.0`), and Claude Code CLI (`2.1.353`) audit; user approved `"fix/upgrade all"`.
- 2026-12-20 — closed `DONE`: follow-up review Approved, 113/113 tests passing, local Claude Code upgraded to `2.1.353` with live discovery & smoke turn verified, bumped `0.1.10` -> `0.1.11`, merged into `main`, tagged `v0.1.11`, and pushed to `origin`.
