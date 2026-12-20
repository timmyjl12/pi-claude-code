# 4. Tasks

## Discover
- [x] T1 — Audit upstream `earendil-works/pi-claude-code` (commits, 40 open PRs, 20 open issues), Agent SDK `0.3.353`, Anthropic SDK `1.23.0`, and Claude Code `2.1.333–2.1.353` changelog (Discover, DONE, `problem.md`)

## Build
- [x] T2 — Update `src/native-types.ts` and `src/billing.ts` (`model`, `stop_details`, refusal/keep-alive events, `overageInUse` guard) (Build, DONE, `evidence/V1-check-and-test.txt`)
- [x] T3 — Update `src/transcript.ts` (PR #88/#39 orphaned tool calls, PR #51 assistant `model` tag, PR #55 blank user text, Issue #30 `(no content)` assistant, Issue #63 user merge separator) (Build, DONE, `evidence/V1-check-and-test.txt`)
- [x] T4 — Update `src/turn-relay.ts` (PR #56 `errorType`, PR #26 Happy Eyeballs 5s timeout, PR #80 shared keep-alive agents) (Build, DONE, `evidence/V1-check-and-test.txt`)
- [x] T5 — Update `src/stream.ts` (PR #51 `responseModel`, PR #69 default `maxTokens`, PR #75 session `cwd`, Issue #86 refusal `stop_details`/diagnostics) (Build, DONE, `evidence/V1-check-and-test.txt`)
- [x] T6 — Update `src/claude-cli.ts` (PR #93 sync deduped PATH lookup, PR #45 status boolean/timeout, PR #73/#74 + CLI 2.1.353 env flags, PR #32/#47/#91/#68/#57/#35 replay fixes, PR #51 digest, PR #56/#81 error/rate-limit, `overageInUse` + refusal event capture) (Build, DONE, `evidence/V1-check-and-test.txt`)
- [x] T7 — Add comprehensive regression tests across `tests/*.test.ts` covering R1–R10 (Build, DONE, `evidence/V1-check-and-test.txt`)

## Validate
- [x] T8 — Run `npm run check && npm test` and record output in `evidence/V1-check-and-test.txt` (Validate, DONE, `evidence/V1-check-and-test.txt`)
- [x] T9 — Upgrade global `@anthropic-ai/claude-code` (`2.1.334` -> `2.1.353`) and run live discovery & smoke verification against `2.1.353` (Validate, DONE, `evidence/V2-claude-353-live.txt`)
- [x] T10 — Run independent code review on the full diff and address any actionable findings (Validate, DONE, `evidence/review-2026-12-20.md`)

## Cutover
- [x] T11 — Bump `package.json` / `package-lock.json` to `0.1.11`, re-verify `npm run check && npm test` (113/113 passing), commit on `local-patches`, merge cleanly into `main`, tag `v0.1.11`, and push to `origin` (Cutover, DONE, `evidence/V1-check-and-test.txt`)

## Cleanup
- [x] T12 — Ensure no temporary files remain and git status is clean on `main` (Cleanup, DONE, `git status`)

## Task Changelog
- `2026-12-20` — Plan created; T1 completed — coding assistant
- `2026-12-20` — T2–T12 completed; initial review 7/7 fixed; follow-up review Approved + 3 additional tests (113/113 passing); live `2.1.353` verified; bumped `0.1.11`, merged into `main`, tagged `v0.1.11`, pushed — coding assistant
