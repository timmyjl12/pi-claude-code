# Claude SDK and upstream audit

**Plan name:** claude-sdk-upstream-audit
**Status:** DONE
**Created:** 2026-11-19 — user
**Owner:** pi coding assistant
**Last updated:** 2026-11-19

Audit of local pi-claude-code f7f46d1 against upstream and Claude Agent SDK 0.3.328, CLI 2.1.328 and Messages SDK 1.10.0 found zero missing upstream commits and no SDK dependency to bump. All 64 tests/typecheck passed and actual latest discovery mapped all 14 routes; independent review and local reproductions identified stream finalization, cold/offline model routing, and thinking-capability fixes to make before upgrading the installed 2.1.321 CLI. No provider source or global CLI was changed.

## Record
- [Final audit](AUDIT.md)
- [Problem](problem.md)
- [Solution and scope](solution.md)
- [Tasks](tasks.md)
- [Verification, context, changelog](context.md)
- [Behavior delta](delta.md)
- [Outcomes](outcome.md)
- [Business report](BUSINESS_REPORT.md)
- [Evidence](evidence/)
