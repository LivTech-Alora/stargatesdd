# Auto-run plan index — ADR-0013

## Agent bootstrap

```text
Read docs/pendig-ideas/plans/plan.md and docs/adr/0013-incremental-edges-alora-sql-search.md.
Execute ONLY the phase listed in Current phase. Do not start later phases.
After DoD: mark checkboxes, append gaps to ADR Parking lot (append-only), local git commit for that phase, update Current phase.
Stop and report if blocked. When all phases done: push and run phase-closure.
```

## Current phase

`1`

## ADR

[`docs/adr/0013-incremental-edges-alora-sql-search.md`](../../adr/0013-incremental-edges-alora-sql-search.md) — Incremental index edge/artifact correctness, Alora SQL call-site extraction, lean search/ops signals

## Protocol

- Sequential: one phase per agent turn unless the user says “continue”
- Implement DoD for Current phase only; mark `[x]` in the ADR
- Append gaps to ADR Parking lot (append-only); do not invent companion pending files
- After Phase 1 close, write a one-line tip below before advancing Current phase

## Commits and push

| Rule | Value |
|------|--------|
| Commits | One local commit per completed phase (messages in ADR DoD) |
| Push | Only after Phase 3 + ADR close (Archive move, README + CONTINUITY, doc-keeper) |

## Phases (ADR-0013)

| Phase | Focus | Link |
|-------|--------|------|
| 1 | Index correctness (edges + intra-file artifact reconcile) | [ADR Phase 1](../../adr/0013-incremental-edges-alora-sql-search.md#phase-1--index-correctness-edges--intra-file-artifact-reconcile) |
| 2 | Alora SQL structural extraction (call-sites) | [ADR Phase 2](../../adr/0013-incremental-edges-alora-sql-search.md#phase-2--alora-sql-structural-extraction-call-sites) |
| 3 | Lean search/ops (hybrid signal + compact ranking explain) | [ADR Phase 3](../../adr/0013-incremental-edges-alora-sql-search.md#phase-3--lean-searchops-lexical-first-signal--compact-ranking-explain) |

## Out of scope

- messIA search merge / FTS/RRF import
- `db` specialist / DB grill ADR (still “not yet” unless user says go)
- Archive reads (except explicit history review)
- skills-graph docs or runtime dependency
- Starting later phases than Current phase

## Phase tip (handoff)

_None yet — filled when closing a phase before advancing Current phase._

<!-- After Phase 1: Do not weaken Phase 1 deletes; SQL enricher must emit edges only for current parse. -->
