# ADR-0031 — Indexer latency follow-ons (measurement-gated)

**Status:** Implemented
**Date:** 2026-07-30
**Architect:** NOW — measurement-gated only after ADR-0030; each phase may be **skipped** if Phase 0/1 metrics show it is not the bottleneck. Improves incremental index cost for lexical/graph ops without LLM or module renames.

## Objective

Optional second-wave latency work: avoid double-reading dirty file bytes, skip unchanged `text_fts` rewrites, heartbeat long jobs, and (only if parse dominates) a small parse pool. Do not implement blindly — promote phases from ADR-0030 telemetry.

## Context

ADR-0030 removes the largest fixed costs (full-tree content hash, unconditional backfill, unbatched file_state, missing PRAGMAs). Remaining costs may still include:

- Dirty files read once for hash in the orchestrator walk, then again inside specialist `collect`
- Text specialist always rewriting FTS rows even when content hash unchanged
- Long alora-plus runs with sparse job JSON updates (operator/status freshness)
- Parse-bound dirty sets where a small worker pool could help

These are **not** product-cut blockers if ADR-0030 already makes warm/1% dirty acceptable. This ADR exists so follow-ons stay scoped and ordered.

**Dependency:** ADR-0030 Phase 5 metrics (`walkMs`, `hashMs`, `parseMs`, `writeMs`, `backfillMs`) before implementing any phase below.

## Decision

One living follow-on workstream with gated phases. **Phase 0 (2026-07-30):** ADR-0030 metrics on alora-plus show warm ~1.6s and ~1% touch ~1.1s with `parseMs`≈0–23, `hashMs`≈70, `backfillMs`=0. Operator incremental path is acceptable for the product cut → **skip Phases 1–4**.

| Phase | Work | Gate | Outcome |
|-------|------|------|---------|
| 0 | Record/read 0030 benchmark numbers; pick which phases apply | Always first | **Done** — see metrics below |
| 1 | Single-read dirty path | `hashMs` + collect I/O still material on 1% dirty | **Skipped** — hashMs ~70ms; not material |
| 2 | Skip `text_fts` rewrite when unchanged | `writeMs` dominated by text | **Skipped** — writeMs ~4–25ms |
| 3 | Heartbeat / richer progress on index job JSON | Long runs; status looks stale | **Skipped** — warm/1% are seconds; no stale-status pain |
| 4 | Optional small parse pool | **Only if** `parseMs` dominates | **Skipped** — parseMs does not dominate |

## Non-goals

- Embedding workers / Bottleneck / embedding queue reclaim — **DEFER** (LLM bucket)
- Full pipeline rename (IndexCoordinator, FileScanner, …) — **REJECT**
- SQL job claim tables / `UPDATE RETURNING` — **REJECT** for product cut
- Custom FTS tokenizer / camelCase split — search-quality backlog, not this ADR
- VACUUM / aggressive optimize — note only in CONTINUITY if ever needed
- Reopening semantic/hybrid/answer/messIA

## Phases

- [x] Phase 0 — Consume ADR-0030 telemetry/benchmarks; decide which phases to implement vs skip
- [x] Phase 1 — **Skipped (not needed)** — hashMs/collect I/O not material after 0030
- [x] Phase 2 — **Skipped (not needed)** — writeMs not text-FTS dominated
- [x] Phase 3 — **Skipped (not needed)** — warm/1% runs are short; heartbeat not justified
- [x] Phase 4 — **Skipped (not needed)** — parseMs does not dominate
- [x] Phase 5 — Validation + CONTINUITY closeout notes

## Phase 0 metric snapshot (alora-plus)

Source: `tools/search-quality/runs/adr-0030-latency-bench.json` (2026-07-30).

| Run | wallMs | hashedCount | dirtyFiles | walkMs | hashMs | parseMs | writeMs | backfillMs |
|-----|--------|-------------|------------|--------|--------|---------|---------|------------|
| warm-noop | 1581 | 85 | 85 | 1269 | 72 | 23 | 4 | 0 |
| dirty-1pct-touch | 1094 | 128 | 0 | 898 | 71 | 0 | 25 | 0 |

Cold `--full` not required for this gate (optional; remains heavy by design).

## Exit criteria

- Phase 0 written (in ADR pending section or CONTINUITY): numbers + chosen phases.
- Every implemented phase has a test or measurable before/after note.
- Skipped phases explicitly marked with reason (not left ambiguous).
- `npm test` green; no embeddings investment; no Archive-as-SoT.
- No giant renames; MCP tool surface unchanged.

## Acceptance criteria (concrete)

| Scenario | Expectation |
|----------|-------------|
| Phase 0 skip-all | ADR closable with “0030 sufficient” rationale |
| Phase 1 on | Dirty file content read once per path (or documented equivalent) |
| Phase 2 on | Unchanged text path does not rewrite `text_fts` content |
| Phase 3 on | Job JSON `updatedAt` advances during long parse/write |
| Phase 4 on | Parse pool behind existing config; default safe; measurable parseMs drop |

## Files likely touched

- None for skipped follow-ons (0030 code already shipped).

## Validation plan

1. `validate-adr.js 0031` after 0030 Implemented
2. Phase 0 metric snapshot (warm noop, 1% dirty)
3. `npm test`
4. Report remaining risks in CONTINUITY

## Pending decisions and gaps

### Core pending

- Collect API shape for content handoff — **n/a** (Phase 1 skipped).
- Whether Phase 4 reuses `indexing.workerThreads` — **deferred forever unless metrics regress**.

### Open questions

- Same-size + same-mtime content replace (rare) remains residual risk after 0030 — accept for product cut.
- ~85 generated WebUI template JS paths on alora-plus can appear “dirty” between runs — exclude/ops note, not a 0031 phase.

### Nice-to-have

- CLI summary line printing phase timings — still nice; not required to close.

## Consequences

- Keeps second-wave work from mixing into 0030.
- Clean “skip and close” — 0030 sufficient for the product cut.
- Caps complexity: parse pool never introduced.

## Next-session prompt

1. **Starting state** — ADR-0030 + ADR-0031 Implemented; `npm test` green; no pending indexer-latency ADRs.
2. **Session objective** — Product-cut ops / dogfood residuals (G2 broad refresh, G3 only with OK); no latency follow-ons unless metrics regress.
3. **Core pending** / **Open questions** / **Nice-to-have** — Generated-asset dirty on alora-plus; G3 ranking; G6 overloads DEFER.
4. **Exit criteria** — Only open work the user prioritizes; CONTINUITY stays current.
