# Verification — `subagent-provider-isolation` (`v0.1.7`)

Date: `2026-12-08`
Command: `npm run check && npm test` (`tsc --noEmit` + `node --disable-warning=DEP0205 --import jiti/register --test tests/*.test.ts`)

Result:
- `tsc --noEmit`: exit 0 (0 errors)
- `npm test`: exit 0 — `tests 91`, `pass 91`, `fail 0` (`duration_ms 85916.161`)
- Included new test: `skips provider, command, and shutdown registration inside a subagent child (PI_SUBAGENT_CHILD=1)` (pass).
- `git diff --check`: exit 0.
