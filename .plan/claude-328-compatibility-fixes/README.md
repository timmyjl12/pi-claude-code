# Claude 2.1.328 compatibility fixes

**Plan name:** claude-328-compatibility-fixes
**Status:** DONE
**Created:** 2026-11-19 — user
**Owner:** pi coding assistant
**Last updated:** 2026-11-19

Implemented the audited stream, routing, and thinking fixes with TDD and iterative independent review. Cut text/thinking now end exactly once, open tools remain sticky errors through late/repeated message_stop frames, exact base/[1m]/default routes survive every discovery order, and selector/body effort follows live capabilities. All 81 tests and TypeScript pass; the reviewer returned SHIP. Global Claude Code is upgraded to 2.1.328 with 14 exact live routes and existing Max auth verified; no authenticated completion was used.

## Record
- [Problem](problem.md)
- [Solution and scope](solution.md)
- [Tasks](tasks.md)
- [Verification, context, changelog](context.md)
- [Behavior delta](delta.md)
- [Outcomes](outcome.md)
- [Business report](BUSINESS_REPORT.md)
- [Evidence](evidence/)
