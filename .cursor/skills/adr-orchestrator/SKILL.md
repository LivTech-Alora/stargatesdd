---
name: adr-orchestrator
description: Orchestrate StarGate-SDD ADR intake, phased execution, validation, handoff, and closeout.
---

# ADR orchestrator

Turn approved architecture decisions into one living ADR per workstream and execute them safely. Code under `src/` remains the source of truth. Never create or modify an ADR without explicit user approval.

## Boundaries

- Pending ADRs live directly under `docs/adr/`; implemented ADRs live under `docs/Archive/adr/`.
- Treat `docs/adr/README.md` as the pending work queue and lifecycle index.
- Do not read, list, search, or validate `docs/Archive/` unless the user explicitly requests historical review or an approved closeout requires targeted archive maintenance.
- Preserve unrelated changes and enforce English-only repository artifacts.
- Use `doc-keeper` and `.cursor/rules/phase-closure.mdc` before an authorized commit or milestone close.
- Helper scripts are read-only; they do not move files, rewrite ADRs, commit, or push.

## Compact inspection

Inspect pending ADR structure before portfolio work:

```bash
node .cursor/skills/adr-orchestrator/scripts/inspect-adrs.js
```

Include implemented ADR metadata only when archive access is explicitly authorized:

```bash
node .cursor/skills/adr-orchestrator/scripts/inspect-adrs.js --include-archive
```

Validate one pending ADR before execution:

```bash
node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0015
```

## Modes

### INTAKE

1. Separate evidence, assumptions, decisions, non-goals, and open questions.
2. Inspect the pending portfolio before assigning a number.
3. Identify duplication, overlap, dependencies, and missing ownership.
4. Ask for explicit approval before writing an ADR or changing the index.
5. Create one file under `docs/adr/` and update `docs/adr/README.md`.

### PORTFOLIO

1. Run `inspect-adrs.js`.
2. Resolve mechanical index/file issues before semantic analysis.
3. Read only implicated live ADRs.
4. Recommend merge, supersede, reorder, link, or new work.
5. Obtain approval before edits.

### EXECUTE

For each approved phase:

1. Run `validate-adr.js`; stop on structural failure.
2. Review inherited debt and open questions.
3. Absorb only correctness fixes or work required by exit criteria; defer independent scope.
4. Implement the selected phase while preserving unrelated changes.
5. Run focused tests and the approved broader suite.
6. Mark `[x]` only after verification; use `[~]` while active and `[ ]` while pending.
7. Refresh pending buckets and the four-part next-session prompt.

Stop on failed tests, unapproved architectural choices, destructive work, missing credentials, material scope growth, ownership conflicts, or git actions outside the approved policy.

### CLOSEOUT

1. Validate the ADR and run the agreed tests.
2. Classify every remaining gap as resolved, absorbed, deferred, rejected, or open with an owner.
3. Invoke `doc-keeper` and follow the phase-closure rule.
4. Set `Status: Implemented`, move the ADR to `docs/Archive/adr/`, and refresh `docs/adr/README.md` plus `docs/CONTINUITY.md`.
5. Re-run `inspect-adrs.js`.
6. Commit, push, or tag only when explicitly authorized.

## Living ADR shape

```markdown
# ADR-NNNN — Title

**Status:** Pending
**Date:** YYYY-MM-DD

## Objective
## Context
## Decision
## Non-goals
## Phases
- [ ] Phase 1 — Deliverable and verification
## Exit criteria
## Pending decisions and gaps
### Core pending
### Open questions
### Nice-to-have
## Next-session prompt
1. **Starting state**
2. **Session objective**
3. **Core pending** / **Open questions** / **Nice-to-have**
4. **Exit criteria**
```

See [examples.md](./examples.md) for non-source-of-truth workflow examples.
