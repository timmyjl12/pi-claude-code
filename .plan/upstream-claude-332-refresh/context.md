# 5. Verification & Acceptance

## Commands & expected results
- V1: `git status --short --branch`, `git rev-parse HEAD`, `git tag -a v0.1.2 ...`, `git push origin v0.1.2` → clean aligned branch and remote tag at baseline commit.
- V2: `git fetch upstream --tags`, `git merge-base HEAD upstream/main`, `git log --oneline --left-right --cherry-pick HEAD...upstream/main` → exact ancestry and zero upstream-only commits, or a reviewed merge if that changes.
- V3: `npm view` exact package metadata, exact npm package extraction/diff, Context7 official SDK stream contract, source flag search → latest contracts and any required compatibility delta documented (`evidence/V3-live-discovery.json`, `evidence/V3-sdk-changelog.md`, `evidence/V3-compliance-analysis.md`).
- V4: `git diff --check` and reviewed focused diff → no whitespace errors; only evidence-backed changes.
- V5: `npm test`, `npm run check`, `npm audit --json`, `npm pack --dry-run --json` → all tests pass, typecheck clean, zero vulnerabilities, intended package contents only.
- V6: `claude --version`, `claude auth status`, real no-completion model discovery, one minimal text completion → 2.1.332, authenticated, all rows mapped, smoke response received.
- V7: `git diff --check`, `git status --short`, final diff review, commit and push → clean branch aligned with origin and no unintended files.

## Regression evidence required
- Existing 81-test suite remains green.
- Existing stream cut/finalization, exact model routing, thinking capability, process lifecycle, and Windows launch tests remain green.
- Real Claude Code 2.1.332 discovery preserves the model catalog and accepts the extension's flags.
- A minimal real completion confirms end-to-end CLI startup, auth, relay, stream translation, and shutdown.

## Live-validation gaps
- Full authenticated tool-call completion is not planned unless the minimal smoke exposes a problem; existing deterministic tool tests cover that path without spending additional quota.
- Cross-platform execution is limited to this Windows host; existing tests retain Windows-specific launch coverage and upstream POSIX behavior remains unchanged.

## Post-launch watch
- Watch the first normal Pi text turn and first tool-call turn after integration — owner: user — trigger: discovery, auth, streaming, or tool errors; rollback CLI to 2.1.330 and/or revert the integration commit if observed.

# 6. Context

## Files & symbols
- `src/claude-cli.ts` — executable resolution, discovery flags, worker launch, process lifecycle.
- `src/stream.ts`, `src/turn-relay.ts` — raw stream event translation and cut-stream handling.
- `src/model-catalog.ts` — fallback/current model routes and capability mapping.
- `src/transcript.ts` — Messages-compatible request generation.
- `package.json`, `package-lock.json` — direct dependency and engine contract.

## Related docs & prior decisions
- `.plan/claude-sdk-upstream-audit/AUDIT.md` — established that the extension intentionally uses raw protocol and no SDK dependency.
- `.plan/claude-328-compatibility-fixes/` — shipped robustness patches that must remain intact.
- `.plan/release-0-1-2/` — validated baseline and release scope.

## Glossary
- Agent SDK: Anthropic's optional TypeScript/Python wrapper around Claude Code; reference contract here, not a runtime dependency.
- Cut stream: interrupted or fallback stream where some normal end events can be absent before `message_stop`.

## Open questions
- None for the local personal end-user refresh. Public third-party distribution requires separate Anthropic guidance/agreement on authentication restrictions, subscription routing, and the `pi-claude-code` name; any future hosting, credential, billing, naming, or binary-distribution change requires re-review.

# 7. Changelog
- 2026-11-25 — Plan created from the user's refresh request; baseline and upstream discovery recorded — pi coding assistant.
- 2026-11-25 — Compliance review documented the local personal end-user basis and explicit public-distribution caveats for authentication restrictions, subscription routing, and package naming; no code/policy behavior changed — pi coding assistant.
- 2026-11-25 — Pi dev dependencies refreshed to 1.6.1 and Node typings to 22.20.7; provider source unchanged — pi coding assistant.
- 2026-11-25 — Full validation passed: 81 tests, TypeScript, zero vulnerabilities, 15-file pack, clean diff — pi coding assistant.
- 2026-11-25 — Global Claude Code upgraded to 2.1.332; auth, 14-route discovery, provider smoke, and post-cutover 81-test/typecheck rerun passed — pi coding assistant.
- 2026-11-25 — Independent review findings resolved; integration commit c16bea5 pushed; final evidence reconciled and plan closed DONE — pi coding assistant.
