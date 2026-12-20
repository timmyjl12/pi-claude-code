# Plan Template — .plan/<plan-name>/

Copy this structure into `.plan/<plan-name>/` and fill one doc per section: `README.md` (index), `problem.md`, `solution.md`, `tasks.md`, `context.md`, `delta.md`, `outcome.md`, `BUSINESS_REPORT.md` (plain-language copy for business stakeholders). Keep runnable verification artifacts (command outputs, query results, screenshots, JSON dumps) in an `evidence/` subfolder, referenced from the task and outcome lines.
This template shows the whole plan in one view; the folder holds the same structure split per file:

| Folder file | Template sections |
|---|---|
| `README.md` | Header block + one-paragraph summary + links to the rest |
| `problem.md` | §1 Problem |
| `solution.md` | §2 Impact & Scope + §3 Solution |
| `tasks.md` | §4 Tasks (single source of progress; its own changelog) |
| `context.md` | §5 Verification & Acceptance + §6 Context + §7 Changelog (context & change history live here) |
| `delta.md` | §9 Behavior Delta (plan-time behavior contract; written before Build tasks) |
| `outcome.md` | §10 Outcome (per-task actuals; written as tasks complete, not at the end) |
| `BUSINESS_REPORT.md` | §8 Business Report |
| `evidence/` | Verification artifacts (§5): command outputs, query results, screenshots, JSON dumps referenced by tasks and outcomes |

`tasks.md` is the single source of task progress — task status is recorded there and nowhere else.
Every root-level status change (defer, reopen, supersede) is logged in both `README.md` and `context.md` §7.

**Plan name:** `<plan-name>`
**Status:** `<DRAFT | ACTIVE | BLOCKED | DONE | SUPERSEDED>`
**Created:** `<YYYY-MM-DD>` — `<initiator>`
**Owner:** `<owner>`
**Last updated:** `<YYYY-MM-DD>`

## 1. Problem
*The observed failure and its verified cause; symptoms before theories. Greenfield ideas have no failure — Origin carries the driver, and Symptom/Root cause state the opportunity instead.*
### Origin
*Where this plan came from — the request verbatim, before it is squeezed into problem form.*
- Requested by: `<user/team>` on `<YYYY-MM-DD>` — `"<request verbatim>"`
- Business driver: `<revenue | cost | risk | compliance | velocity>`
### Symptom
*Observed behavior, where it appears, and when it started or triggers.*
- `<what breaks, on which surface>` — `<since / trigger condition>`

### Evidence
*Measured facts only: numbers with units, query/statement IDs, `file:line` refs; flag hypotheses.*
- `<metric>` = `<value>` `<unit>` (query `<query/statement id>`)
- `path/to/file.ext:123` — `<what the code does>`

### Root cause
*The single verified mechanism behind the symptom, traced to code or data.*
`<root cause>`

### Misdiagnoses corrected
*Believed first, and why it was wrong — prevents re-litigating dead ends.*
- Believed: `<first theory>`. Wrong because: `<evidence>`.

## 2. Impact & Scope
*Who and what is affected, how far the damage reaches, what is out of scope.*
### Data surfaces affected
*Declared footprint: tables, semantic models, reports, pipelines touched by the problem or fix. Tick each item at DONE review; anything touched outside this list is recorded in the matching `outcome.md` entry.*
- `catalog.schema.table` — `<rows/partitions affected>`
- `<semantic model / report>` — `<measure or visual affected>`

### Consumers
*People, jobs, or apps that read or depend on the affected surfaces.*
- `<consumer>` — `<dependency, expected vs actual>`

### Severity & blast radius
*How bad, how widespread, and whether it is contained or spreading.*
- `<critical|high|medium|low>` — `<scope, reach, growth trend>`

### Non-goals
*Related fixes deliberately excluded from this plan.*
- `<excluded item>` — `<reason / follow-up plan>`

## 3. Solution
*Chosen approach with rationale, rejected alternatives, and the contract to implement.*
### Decision & rationale
*What will be done and why this option wins over the alternatives.*
`<decision>` — `<rationale>`

### Options considered
*At least two alternatives with concrete trade-offs, lettered in evaluation order.*
- A. `<option>` — pro: `<...>`; con: `<...>`
- B. `<option>` — pro: `<...>`; con: `<...>`
- C. `<option>` — pro: `<...>`; con: `<...>`

### Design
*Contracts, grain, keys, and invariants the implementation must uphold.*
- Input: `<source / catalog.schema.table>`; Output: `<target>`
- Grain: `<one row per ...>`; Keys: `<...>`
- Invariants: `<must always hold>`; Failure mode: `<...>`

### Risks & rollback
*What could go wrong in shipping this, and how prior behavior is restored. Every plan carries a rollback path — "cannot roll back" is itself a risk line.*
- `<risk>` — likelihood `<H/M/L>`, impact `<H/M/L>` — mitigation: `<...>`
- Rollback: `<how prior behavior is restored, and how long it takes>`

### Approval status
*Explicit sign-off (or its absence) and date.*
- `<owner/user>` — `<APPROVED | PENDING | REJECTED>` on `<YYYY-MM-DD>`

## 4. Tasks
*Checklist per phase; IDs stay stable. Format: `- [ ] T<n> — <action> (phase, PENDING|IN_PROGRESS|DONE|BLOCKED, verification ref)`.*
### Discover
*Find sources, owners, and unknowns before touching anything.*
- [ ] T1 — `<action>` (Discover, PENDING, `<verification ref>`)

### Build
*Implement the change defined in section 3 and the behavior contract in §9 (delta.md).*
- [ ] T2 — `<action>` (Build, PENDING, `<verification ref>`)

### Validate
*Prove behavior with the checks from section 5.*
- [ ] T3 — `<action>` (Validate, PENDING, `<verification ref>`)

### Cutover
*Switch consumers to the new behavior; retire the old path.*
- [ ] T4 — `<action>` (Cutover, PENDING, `<verification ref>`)

### Cleanup
*Remove scaffolding, dead code, and transient artifacts.*
- [ ] T5 — `<action>` (Cleanup, PENDING, `<verification ref>`)

## 5. Verification & Acceptance
*How completion is proven: runnable checks, expected outputs, what cannot be validated yet.*
### Commands & expected results
*Exact command and the expected observable result. Store the produced artifact under `evidence/` and reference it from the task line.*
- `<command>` → `<expected result>`

### Regression evidence required
*Evidence the old behavior is fixed and nothing else broke.*
- `<artifact: test run, query output, screenshot>` for `<behavior>`

### Live-validation gaps
*What could not be verified live, and how residual risk is covered.*
- `<unvalidated path>` — `<reason>` — `<mitigation / follow-up>`

### Post-launch watch
*Proof at ship time decays; this is how fruition is defended.*
- Watch `<metric/alert>` for `<period>` — owner: `<name>` — trigger: `<what constitutes regression, and the follow-up plan it opens>`

## 6. Context
*Everything a fresh reader needs: code pointers, data contracts, terminology, open threads.*
### Files & symbols
*`path:line` references to the code that matters.*
- `path/to/file.ext:123` — `<symbol>` — `<why it matters>`

### Tables
*Data contracts, using `catalog.schema.table` placeholders.*
- `catalog.schema.table` — grain: `<one row per ...>`; keys: `<...>`; notes: `<...>`

### Related docs & prior decisions
*Links to specs, tickets, or earlier decisions this plan relies on.*
- `<doc / ticket / decision>` — `<relevance>`

### Glossary
*Terms someone outside the domain could misread.*
- `<term>` — `<definition>`

### Open questions
*Unresolved items, each with an owner or a needed decision.*
- `<question>` — `<owner / needed by>`

## 7. Changelog
*One dated line per change; newest last.*
- `<YYYY-MM-DD>` — `<change>` — `<by>`

## 8. Business Report
*Plain-language version for business stakeholders; lives in `BUSINESS_REPORT.md`. No jargon, no file paths, no statement IDs — business-visible facts, dollar sizes, and asks only.*
### Problem
*One paragraph: what the business sees, how much, since when, and the reassurance (or not) about totals.*
- `<business-visible symptom>` — `<size in $ / %>` — `<since when>`

### Proposed solutions
*Business-grade options with effort and reversibility, plus the recommendation.*
- Option 1: `<quick action / relabel>` — effort: `<days>`; reversible: `<yes/no>`
- Option 2: `<durable fix>` — effort: `<weeks>`; depends on: `<data owner / inputs>`
- Recommended path: `<sequencing>`

### Success metrics
*Baseline to target defines fruition; without it, DONE is an opinion.*
- `<metric>` — baseline `<value>` → target `<value>` by `<YYYY-MM-DD>` — source: `<where it is measured>`

### Decisions requested
*Minimum actionable asks, each yes/no or a name.*
- `<decision 1> (Y/N)`
- `<decision 2> (<name/team>)`

### What does not change
*Explicit reassurance about totals/consumers where true.*
- `<totals / SLAs unchanged statement>`

## 9. Behavior Delta
*Lives in `delta.md` — written during planning, before any Build task starts. Requirements name observable behavior (rows, surfaces, measures), never implementation; every scenario is a WHEN/THEN pair wired 1:1 to a §5 verification command. Requirements are stable, named units: a later plan that changes the same behavior copies the whole block from the current contract into its own MODIFIED section — this file is where that later plan looks.*

### Added Requirements
*New observable behavior. Use SHALL/MUST.*
- `Requirement: <name>` — `<SHALL statement>`
- Scenario `<name>` — WHEN `<trigger>` → THEN `<observable result>` (verified by `<T-id>`)

### Modified Requirements
*Changed behavior. Copy the ENTIRE current requirement block — header, text, all scenarios — from the contract it replaces (prior `delta.md`, conformance plan, or DQ register reference), then edit it in place. The full copied block is the old-behavior baseline that §5 regression evidence tests against; a free-text summary of "what changed" is not regression evidence.*
- `Requirement: <name>` — full copied block, edited in place
- Held before: `<old behavior>` (evidence: `<contract / query / test ref>`) → Holds now: `<new behavior>` (verified by `<T-id>`)

### Removed Requirements
*Retired behavior. Each removal carries `Reason:` and `Migration:` (where consumers go now); a removal without a migration line is not ready, matching §4 Cutover.*
- `Requirement: <name>` — Reason: `<why>` — Migration: `<new path>`

### No Requirements Changed
*State this explicitly for a pure process, tooling, or documentation plan. Never invent a requirement to fill the section.*

## 10. Outcome
*Lives in `outcome.md` — one entry per task, written at the moment that task's verification completes (deploy/validate result, polled run terminal status, test run, query result in hand), never reconstructed later from memory. 2–3 sentences of actuals: what shipped, why the winning option from §3 won, what diverged from the plan. No entry without a verification ref (`§5` command, query/statement ID, or a run's polled result); an unverified deviation is written to §5 Live-validation gaps instead, not here. Discovered follow-up work becomes its own task in `tasks.md`, not a note here. This file plus §7 is the raw material for the README one-paragraph summary when the plan closes.*

### T<n> — <task title, matching tasks.md>
`<2–3 sentences: what shipped, why this path, captured while fresh.>`
**Deviation from plan:** `<what differs from §3/§4 and why>` — omit if none.
**Follow-up:** `<discovered gap, out of scope>` — omit if none; add its task.
_Captured: `<YYYY-MM-DD>` · verification: `<§5 ref / query id / run_id + result state>`_
