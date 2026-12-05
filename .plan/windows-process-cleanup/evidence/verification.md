# Verification — `windows-process-cleanup` (`v0.1.5`)

Date: `2026-12-04`
Command: `npm run check && npm test` (`tsc --noEmit` + `node --disable-warning=DEP0205 --import jiti/register --test tests/*.test.ts`)

Result:
- `tsc --noEmit`: exit 0 (0 errors)
- `npm test`: exit 0 — `tests 88`, `pass 88`, `fail 0` (`duration_ms 84826.25`)
- Included new test: `killProcessTree awaits teardown of a spawned child process` (`572.5ms`, pass).
