# 2. Impact & Scope

## Data surfaces affected
- [x] src/stream.ts and src/turn-relay.ts — open text/thinking/tool lifecycle and relay completion.
- [x] src/claude-cli.ts — accurate retryable incomplete-tool error reporting.
- [x] src/model-catalog.ts and src/transcript.ts — fallback/current routes and thinking/effort capability mapping.
- [x] tests/stream.test.ts, tests/turn-relay.test.ts, tests/model-catalog.test.ts, tests/transcript.test.ts, tests/claude-cli.test.ts — regression coverage.
- [x] npm-global @anthropic-ai/claude-code — upgraded 2.1.321 to 2.1.328 after validation.
- [x] .plan/claude-328-compatibility-fixes/ — implementation and verification record, including reviewer reports moved from .omp.

## Consumers
- Pi users of Claude Code provider turns, tool calls, model selection, and thinking controls.

## Severity & blast radius
- Medium: rare cut-stream contract violations and cold/offline wrong-model potential; normal baseline tests are green. Changes are confined to five source files and their tests.

## Non-goals
- No upstream merge, Agent SDK migration, package release, commit, or push.
- No authenticated smoke/tool completion or subscription-quota spend; live discovery is allowed.
- No manual fixed-budget thinking implementation for non-adaptive models; unsupported levels are hidden and direct adaptive-effort requests fail explicitly.

# 3. Solution

## Decision & rationale
Use focused TDD patches: track open blocks from start, close only text/thinking at message_stop, reject all open tools; give fallback rows exact routes and make alias registration order-independent; derive Pi thinking levels from live capabilities and block unsupported direct effort requests. Upgrade the global CLI only after all checks pass.

## Options considered
- A. Targeted fixes with regression tests — pro: addresses root causes with small rollback surface; con: touches several edge-state paths.
- B. Upgrade CLI only — pro: fast; con: exposes wrong-alias and latest cut-stream cases without fixing them.
- C. Migrate to Agent SDK — pro: typed wrapper; con: large unnecessary rewrite of working relay/provider behavior.

## Design
- Open-block invariant: every content_block_start is open until matching content_block_stop. At message_stop, text/thinking close exactly once; any open tool makes the turn incomplete.
- Relay invariant: complete requires a stop reason and no open tool block, including zero-delta blocks.
- Routing invariant: explicit model IDs route as themselves; aliases may resolve only to their current target and cannot overwrite an exact route.
- Thinking invariant: selector and request body agree with live off/adaptive/effort capabilities; non-adaptive explicit reasoning never emits output_config.effort.
- CLI invariant: global claude --version reports 2.1.328 and real shouldQuery:false discovery succeeds after upgrade.

## Risks & rollback
- Duplicate or missing stream events — likelihood M, impact M — mitigation: focused normal/cut/zero-delta/duplicate tests and independent review.
- Existing model aliases/routes change behavior — likelihood M, impact H — mitigation: fresh-process and discovery-order tests for old and current IDs.
- Thinking options become unavailable on non-adaptive models — likelihood M, impact M — mitigation: preserve off, hide only unsupported effort, fail explicit unsupported direct requests clearly.
- Global CLI upgrade affects other workflows — likelihood M, impact M — mitigation: pin 2.1.328, verify version/discovery; rollback with npm install -g @anthropic-ai/claude-code@2.1.321.
- Rollback: git diff-based restoration of the five source files and five test files, plus npm-global reinstall of 2.1.321; no database or remote state involved.

## Approval status
- User approved "fix/upgrade" on 2026-11-19. Authenticated completions remain excluded as stated in the work announcement.
