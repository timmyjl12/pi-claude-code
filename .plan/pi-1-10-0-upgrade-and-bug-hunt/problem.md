# 1. Problem

## Origin
- Requested by: user on `2026-12-14` — "pi has been updated. I want you to iterate (open a background agent) for each respective pi extension we use and make sure it is up to date and look for bugs too" (followed by release request: review, bump version, commit, tag, push).
- Business driver: compatibility and reliability.

## Symptom
- Pi upgraded from `1.7.0` to `1.10.0` (introducing 1.8.0–1.10.0 breaking changes and new APIs: `getShellConfig()` `commandTransport: "env"`, `SessionManager.open()` / `getCustomSessionDir()`, `pi.appendUsage()`, `ProviderModelConfig` `label`/`rank`/`samplingParamsByThinkingLevel`, `codemode` `reachesTools`, `gpt-6.3-astra` & llama.cpp thinking restrictions, Kitty CSI-u / `modifyOtherKeys`, and `before_agent_start` model switch fix), while `pi-claude-code` still developed and tested against `1.7.0`.

## Evidence & Root cause
Audited `pi-claude-code` directly against `@earendil-works/pi-*@1.10.0` types, changelog, and runtime. Verified findings:
- **Fix — missed child exit / 20 s hang in discovery:** check `child.exitCode !== null` / `signalCode !== null` in `childExit()` and attach `exitPromise` before draining stdout in `discoverClaudeModels()` (`src/claude-cli.ts`).
- **Fix — unawaited Windows shutdown teardown:** await `Promise.allSettled([...activeChildren].map(killProcessTree))` in `closeClaudeProcesses()` (`src/claude-cli.ts`).

## Misdiagnoses corrected
- None beyond the verified code-level findings above.
