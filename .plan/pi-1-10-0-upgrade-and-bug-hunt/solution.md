# 2. Impact & Scope

## Data surfaces affected
- [x] `pi-claude-code` files: `src/claude-cli.ts`, `tests/model-discovery.test.ts`, `package.json`, `package-lock.json`
- [x] `.plan/pi-1-10-0-upgrade-and-bug-hunt/`

## Consumers
- Local Pi 1.10.0 interactive TUI, RPC, print, and subagent sessions loading `@timmyjl12/pi-claude-code`.

## Severity & blast radius
- Medium–High — ensures Pi 1.10.0 compatibility, accurate session usage accounting, and fixes verified runtime/UI bugs without breaking older Pi hosts (`peerDependencies` unchanged, new APIs feature-detected).

## Non-goals
- Publishing to npm registry (user runs `scripts/publish.mjs` interactively for 2FA).
- Changing public command/tool names or breaking cross-extension contracts in workspace `INTEGRATION.md`.

# 3. Solution

## Decision & rationale
Bumped `@earendil-works/pi-*` devDependencies `^1.7.0` -> `^1.10.0` (peerDependencies unchanged; verified up to date with `upstream/main`). Implement all verified Pi 1.8–1.10 compatibility upgrades and bug fixes with regression tests, verify with the repo's full check suite and Pi 1.10.0 `DefaultResourceLoader` and release as patch `v0.1.8`.

## Options considered
- A. Dev-dependency bump only — con: misses Pi 1.8–1.10 API improvements (`pi.appendUsage`, model `label`/`rank`, restricted thinking clamping, Kitty CSI-u) and confirmed bugs.
- B. Full Pi 1.10.0 audit + verified fixes + regression tests + patch release (Chosen) — pro: resolves compatibility and bugs test-first while preserving backward compatibility via feature detection.

## Risks & rollback
- Risk: subtle behavioral shift on older Pi hosts — likelihood L, impact M — mitigation: `peerDependencies` unchanged and Pi 1.8+ APIs (`pi.appendUsage`, `getSessionDir`, etc.) are feature-detected and error-isolated.
- Rollback: revert commit `abecb00` or check out tag `v0.1.7`.

## Approval status
- User — `APPROVED` on `2026-12-14`.
