# 10. Outcome

- **T1** — Attributed all 11 `claude-code` failures to the 51-char Onshape tool added by `tool_search` at session line 1128; separated the meta/neuralwatt/agy failures as a truncated PNG in history (line 1439). Verification: session scans in problem.md.
- **T2/T3** — Shipped `nativeToolSuffix`/`nativeToolName`/`nativeToolNameMap`; aliases won over a 55 cap because radius names reach 59 chars. 98/98 tests and tsc pass (`evidence/V1-check-and-test.txt`).
- **T4** — Reviewer found no blockers/majors; two nits (theoretical reverse-map collision on the collapsed path, valid names that literally equal another's alias) accepted as practically unreachable (`evidence/review-2026-12-16.md`).
- **T5** — Live probe on claude-haiku-5-5 / Claude Code 2.1.334: 64-char native pass-through and aliased 59-char radius name both called and mapped back to Pi names; disproved the risk that Claude Code caps MCP names below 64. First probe with a run of 49 `x` characters showed the model miscounting the name (not a provider defect), so the probe uses a non-repetitive name (`evidence/V2-live-probe.txt`).
- **T6** — Released `v0.1.10` on `local-patches`.
