# pi-claude-code upstream and Claude SDK audit

**Audit date:** 2026-11-19
**Local:** `f7f46d1d28b2d1bc93556985098a632ceadafe71` (`0.1.1`)
**Upstream:** `d5b5e04c314d3452d357174d16d10dda34daa2d2` (`upstream/main`)
**Latest baselines:** Claude Agent SDK `0.3.328`, Claude Code CLI `2.1.328`, Anthropic Messages SDK `1.10.0`

## Executive verdict

- **No upstream update is missing.** `upstream/main` is an ancestor of local HEAD, with **0 upstream-only commits**. The local branch is 9 commits ahead.
- **No Claude SDK dependency needs upgrading.** This extension intentionally launches Claude Code and uses raw `stream-json` plus the Anthropic Messages API; it does not import either SDK package.
- **Normal latest-model discovery and protocol usage are compatible.** The actual `2.1.328` CLI accepted the discovery handshake, all 14 returned routes mapped successfully, and every local discovery/worker flag was accepted by the latest executable.
- **Two local compatibility fix sets are recommended before upgrading the installed CLI:** finalize/reject open stream blocks correctly at `message_stop`, and repair cold/offline model routing plus thinking-capability metadata.
- **An installed CLI update is available:** `2.1.321` → `2.1.328`. The latest executable passed discovery and flag checks, but the local fixes should land first to avoid wrong-model and cut-stream edge cases.
- **Do not merge upstream or rewrite the provider around the Agent SDK.** Neither action addresses the verified gaps.

## 1. Upstream comparison

`git merge-base --is-ancestor upstream/main HEAD` succeeded, and `git log HEAD..upstream/main` was empty.

| Check | Result |
|---|---|
| Upstream-only commits | **0** |
| Local commits ahead | **9** |
| Upstream HEAD | `d5b5e04` — rebuild user messages from Pi history to drop native reminders (#27) |
| Local HEAD | `f7f46d1` — Release 0.1.1 |

Therefore all merged upstream improvements are already in our history. Local-only changes include Windows/process lifecycle work, current model handling, terminal-title suppression, cache-warming isolation, packaging, and release metadata.

**Evidence:** [V1-upstream-gap.txt](evidence/V1-upstream-gap.txt), [V1-local-only-commits.txt](evidence/V1-local-only-commits.txt), [V1-local-diff-stat.txt](evidence/V1-local-diff-stat.txt).

## 2. What “latest Claude SDK” means here

There are three relevant artifacts:

| Artifact | Latest checked | Role in this provider |
|---|---:|---|
| `@anthropic-ai/claude-agent-sdk` | `0.3.328` | Reference for Claude Code CLI options, control protocol and message declarations; **not imported** |
| `@anthropic-ai/claude-code` | `2.1.328` | Executable/protocol implementation actually launched by the provider |
| `@anthropic-ai/sdk` | `1.10.0` | Reference for raw Messages API content, streaming, thinking, effort and stop reasons relayed by the provider; **not imported** |

Agent SDK `0.3.328` declares `claudeCodeVersion: 2.1.328`, so the Agent SDK and CLI baselines are aligned. The Agent SDK README also confirms that the old Claude Code SDK is now the Claude Agent SDK.

## 3. Compatibility results

### CLI launch and flags

The latest executable accepted all flags used by model discovery and turn workers. Parse-only checks covered hidden options including `--system-prompt-file`, `--max-turns`, `--permission-prompt-tool=stdio`, `--thinking-display`, `--max-thinking-tokens`, and effort through `max`; public help covers the streaming/replay options. The actual `2.1.328` binary also contains the environment switches used by the extension, including `CLAUDE_CODE_EXTRA_BODY`, retry/output limits, file-mention suppression and compaction controls.

The extension's real `discoverClaudeModels()` handshake passed against the actual latest executable with `shouldQuery: false`; no model completion was requested.

**Evidence:** [V2-latest-cli-help.txt](evidence/V2-latest-cli-help.txt), [V2-latest-cli-hidden-flag-parse.txt](evidence/V2-latest-cli-hidden-flag-parse.txt), [V2-latest-worker-flag-parse.txt](evidence/V2-latest-worker-flag-parse.txt), [V2-latest-cli-env-strings.txt](evidence/V2-latest-cli-env-strings.txt), [V2-live-latest-discovery.json](evidence/V2-live-latest-discovery.json).

### Model catalog and thinking/effort

All **14/14** live-discovered rows mapped to Pi models and native routes. This includes:

- `sonnet` → `claude-sonnet-5-5`
- `haiku` → `claude-haiku-5-5`
- `fable` → `claude-fable-5-2`
- `default`/`opus` → `claude-opus-5-5`

The mapped models retain 1M-context/128K-output metadata where Pi's catalog provides it. Live `supportsThinkingOff` values correctly override inherited guesses for request-body selection, but not for Pi's level selector (F3). `low`, `medium`, `high`, `xhigh`, and `max` effort values match both Agent SDK `ModelInfo` and Messages SDK `BetaOutputConfig`. Adaptive thinking with `display: "summarized"` remains valid.

**Evidence:** [V2-live-latest-mapped-models.json](evidence/V2-live-latest-mapped-models.json), shipped Agent SDK `ModelInfo`, shipped Messages SDK `BetaOutputConfig` and `BetaThinkingConfigAdaptive` under `evidence/sdk-0.3.328/` and `evidence/messages-sdk-1.10.0/`.

### Messages, results and billing

- Local assistant content and stream deltas cover the Messages SDK blocks this provider can request: text, thinking, redacted thinking and custom `tool_use`.
- Result handling accepts the documented success shape and fails closed on errors, including newer result subtypes it does not enumerate.
- `rate_limit_info.isUsingOverage` remains present in Agent SDK `0.3.328`; newer optional billing fields are safely ignored.
- Additional Agent SDK message variants are ignored by the local turn loop. This is safe for the provider's configuration; notably, Agent SDK declares `session_writes_lost` as safe to ignore.
- The new Messages SDK `compaction` stop reason is not mapped locally, but this provider explicitly disables auto/manual compaction and does not request server compaction. Unexpected reasons fail closed rather than being misreported.
- Agent SDK `0.3.290+` guarantees `message_stop` on cut streams. The relay rejects a tool call with pending input deltas at `message_stop`, but a zero-delta open tool block and the non-relay path are not covered (F1). When `message_delta`/stop_reason is absent, the relay already fails the turn conservatively rather than emitting `done`.

## 4. Findings and recommended action

### F1 — Cut streams can omit required end events and accept incomplete tool calls

**Priority:** Fix before the next release/CLI upgrade; edge-case correctness, not a normal-turn regression.

The latest streaming contract permits `message_stop` without `content_block_stop` on a cut stream. Pi requires authoritative `text_end`/`thinking_end`/`toolcall_end` events; `done` does not synthesize them. The successful-`done` findings below require a delivered stop reason. If `message_delta` leaves stop_reason absent on the relay path, the provider already throws instead of completing.

Verified behavior:

- `src/stream.ts` has no `message_stop` finalizer for still-open text/thinking blocks. The text reproduction emitted `start`, `text_start`, `text_delta`, `done`, with **`textEndCount: 0`**, `stopReason: "stop"`, and `relayCaptureComplete: true`.
- `src/turn-relay.ts` only tracks open tool arguments after an `input_json_delta`. A tool block cut before its first delta passed as complete and emitted `start`, `toolcall_start`, `done`, with **`toolcallEndCount: 0`** and `stopReason: "toolUse"`.
- The non-relay translator path likewise has no open-tool rejection at `message_stop`.

**Evidence:** [text repro](evidence/V2-missing-content-block-stop-repro.json), [zero-delta tool repro](evidence/V2-missing-tool-block-stop-repro.json), [text script](evidence/repro-missing-content-block-stop.ts), [tool script](evidence/repro-missing-tool-block-stop.ts), [official cut-stream excerpts](evidence/V2-context7-cut-stream.txt), [Agent SDK changelog](evidence/V2-sdk-CHANGELOG.md) versions `0.3.287` and `0.3.290`.

**Recommended patch scope:** track every open block from `content_block_start` in both the translator and relay capture. Close remaining text/thinking blocks on `message_stop`, removing each block from the open collection at `content_block_stop` so no end event is duplicated. Reject any tool block still open at `message_stop`—including zero-delta blocks and the non-relay path—instead of emitting `done`/`toolcall_end`. Preserve the existing error for a missing stop reason. Add text, thinking, zero/nonzero-delta tool, duplicate-end, and missing-stop-reason regressions.

### F2 — Static aliases can route explicit older models to newer models on cold/offline runs

**Priority:** Fix before upgrading the installed CLI to 2.1.328.

`src/model-catalog.ts:32-101` still defines default/Opus through `opus[1m]`, `sonnet` as Sonnet 5, and `haiku` as Haiku 4.5. CLI 2.1.328 instead advertises `opus`, Sonnet 5.5 and Haiku 5.5 as those aliases' targets.

Live `fetchModels` maps all 14 rows correctly, but static registration runs at module load before discovery. Cold/print/list/offline/pre-refresh paths can lack the live remap. A fresh-process check proved:

- `nativeModel("claude-sonnet-5")` → `sonnet`, which CLI 2.1.328 resolves to **Sonnet 5.5**;
- `nativeModel("claude-haiku-4-5-20251001")` → `haiku`, which CLI 2.1.328 resolves to **Haiku 5.5**.

Thus this is a wrong-model routing issue, not just stale display metadata. The older explicit models remain in the latest catalog and should retain their exact IDs.

**Evidence:** [V2-static-route-and-capability-check.json](evidence/V2-static-route-and-capability-check.json), [live discovery](evidence/V2-live-latest-discovery.json).

**Recommended patch scope:** make fallback rows use their own `resolvedModel` as the native route (preserving an intentional `[1m]` suffix), rather than storing a moving alias as an explicit model's route. Refresh fallback rows/aliases from a pinned current discovery snapshot, and reserve alias routing for `default` and live aliases whose resolution is known. A snapshot refresh alone would re-arm the bug at the next alias move. Add fresh-process/no-refresh tests proving explicit Sonnet 5 and Haiku 4.5 are sent as their exact IDs, plus the new 5.5 aliases, default/Opus, and discovery-order independence.

### F3 — Live thinking capabilities are not fully applied to Pi's selector and effort options

**Priority:** Fix with F2.

The request-body capability override works for an unset Haiku 5.5 request: it correctly selects adaptive low effort rather than disabled thinking. However, the copied Pi `thinkingLevelMap` still exposes `off`, contradicting live `supportsThinkingOff: false`.

For Haiku 4.5, live discovery omits effort/adaptive-thinking support, yet Pi exposes minimal/low/medium/high and `buildExtraBody(..., { reasoning: "high" })` emits `output_config.effort = "high"`. The field exists in Messages SDK 1.10.0, but the selected live model does not advertise support for it.

**Evidence:** [V2-thinking-capability-check.json](evidence/V2-thinking-capability-check.json), [static-import check](evidence/check-thinking-capabilities.ts), [live discovery](evidence/V2-live-latest-discovery.json).

**Recommended patch scope:** derive Pi's `thinkingLevelMap` from live capabilities for built-in models as well as fallback models: set `off: null` when thinking cannot be disabled, filter unsupported effort levels, and prevent `buildExtraBody` from emitting effort on models without effort support. Add selector-level and request-body tests using the actual Haiku 5.5 and Haiku 4.5 discovery rows.

## 5. Recommended sequence if changes are approved

1. Patch open-block finalization/rejection and add the focused stream regressions.
2. Repair static/alias routing and live thinking-capability maps, with fresh-process and selector/body tests.
3. Run `npm test`, `npm run check`, and all audit reproductions: text/thinking need exactly one end event before `done`; open tools must error; explicit older model routes must stay exact; unsupported thinking/effort options must not be advertised or sent.
4. Update the npm-global installation with `npm install -g @anthropic-ai/claude-code@2.1.328`, then run one authenticated smoke turn and one tool-call turn. These completion calls were deliberately not spent during this read-only audit.
5. Do not merge upstream or migrate to the Agent SDK as part of these fixes; neither is necessary.

## 6. Validation record

- `npm test`: **64/64 passed**, 0 failed ([output](evidence/V4-npm-test.txt)).
- `npm run check`: **passed**, `tsc --noEmit` reported no errors ([output](evidence/V4-npm-check.txt)).
- Installed CLI: **2.1.321** from npm-global `@anthropic-ai/claude-code@2.1.321`; latest checked: **2.1.328** ([version](evidence/V4-installed-cli-version.txt), [package](evidence/V4-installed-cli-package.txt)). Update through npm when convenient; the current installation was not changed.
- Actual CLI 2.1.328 discovery: **passed**, with all 14 routes mapped; no authenticated completion was spent.
- Independent review: **completed**, with trigger qualifications and two additional edge cases independently identified and then reproduced locally ([review/resolution](evidence/V5-independent-review.md)).

## 7. Evidence index

- Upstream: `evidence/V1-*`
- Agent SDK declarations/package: `evidence/sdk-0.3.328/`
- Messages SDK declarations/source: `evidence/messages-sdk-1.10.0/`
- Latest CLI metadata/help/flag checks: `evidence/V2-latest-*`
- Live discovery and mapped models: `evidence/V2-live-latest-*`
- Cut-stream contract and reproductions: `evidence/V2-context7-cut-stream.txt`, `evidence/V2-missing-content-block-stop-repro.json`, `evidence/V2-missing-tool-block-stop-repro.json`
- Static route/capability checks: `evidence/V2-static-route-and-capability-check.json`, `evidence/V2-thinking-capability-check.json`
- Independent review and resolution: `evidence/V5-independent-review.md`
- SDK changelogs: `evidence/V2-sdk-CHANGELOG.md`
