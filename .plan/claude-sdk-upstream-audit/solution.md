# 2. Impact & Scope

## Data surfaces affected
- [x] Local src/, tests/, package metadata, README.md, ARCHITECTURE.md — inspected and tested; no behavior changed.
- [x] Upstream earendil-works/pi-claude-code refs and history — fetched and compared.
- [x] Published Claude Agent SDK 0.3.328, Claude Code CLI 2.1.328 and Anthropic Messages SDK 1.10.0 metadata/types — compatibility baseline checked.
- [x] Installed Pi event-stream/model-runtime contracts — read to verify end-event and thinking-level semantics after findings.

## Consumers
- Users of the local Claude Pro/Max provider — need continued working streaming, tool relay, lifecycle, and authentication behavior.

## Severity & blast radius
- Low currently; no known production failure. Unexamined protocol drift could affect all provider turns if present.

## Non-goals
- No automatic merge, dependency upgrade, release, or provider rewrite.
- No switch from the working CLI bridge to the Agent SDK library without a separate justified change.

# 3. Solution

## Decision & rationale
Perform a read-only source/history/SDK-type audit, run existing tests and TypeScript checks, and recommend only evidence-backed changes. This preserves the working version while finding actionable gaps.

## Options considered
- A. Read-only audit with verification — pro: low risk and precise; con: does not itself ship improvements.
- B. Merge upstream and upgrade immediately — pro: faster adoption; con: risks regressions and may import irrelevant changes.
- C. Replace the CLI bridge with the Agent SDK — pro: typed API; con: major architectural change not justified by the request or current evidence.

## Design
- Inputs: local HEAD and tests; upstream fetched refs; npm package metadata and shipped SDK declarations.
- Output: cited findings ranked by compatibility value and risk, with verification evidence.
- Invariants: no provider behavior changes; distinguish SDK library compatibility from installed CLI compatibility; do not treat version number alone as proof.

## Risks & rollback
- Latest release moves during audit — likelihood M, impact L — mitigation: pin observed versions and timestamps.
- SDK internals differ from supported CLI JSON protocol — likelihood M, impact M — mitigation: verify actual bridge inputs/outputs against shipped declarations and CLI behavior.
- Rollback: no provider code changes; remove only audit artifacts if requested.

## Approval status
- User approved this read-only audit by request on 2026-11-19.
