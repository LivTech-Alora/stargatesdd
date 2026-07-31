# ADR-0030 — Indexer latency: cheap change detection + less fixed work

**Status:** Implemented
**Date:** 2026-07-30
**Architect:** NOW — improves incremental/full index latency for the lexical + graph product cut (no LLM); alora-plus re-index and warm noops stay operator-critical.

## Objective

Cut index-run wall time with small, measurable changes: avoid hashing unchanged files, skip fixed SQL work when unnecessary, batch file_state writes, cap/skip unreadable binaries, tune SQLite open PRAGMAs, and emit phase telemetry. No architecture rewrite.

## Context

Today `IndexOrchestrator.walkFilesWithHash` reads every file to compute a content hash before dirty selection. `file_state.mtime` is stamped with `Date.now()` rather than FS mtime, so mtime/size cannot short-circuit hashing. `backfillUnambiguousTargets` runs on every index (including warm noops with zero dirty code writes). `setFileState` is called per dirty path outside a single transaction. Walk has no max-size / binary skip aligned with the text specialist. SQLite open sets WAL but not `busy_timeout` / `synchronous=NORMAL` on the main open path (busy_timeout is only set inside backfill). Telemetry records total `durationMs` without walk/hash/parse/write/backfill splits, so further optimization is guesswork.

Evidence (code SoT): `src/infrastructure/indexing/index-orchestrator.ts`, `src/infrastructure/sqlite/artifact-store.ts`, `src/infrastructure/sqlite/schema.sql`.

## Decision

Implement a Phase-1 latency pack only:

1. **Cheap change detection** — During walk, `stat` path → compare persisted FS `mtime` + `size` (when present) against `file_state`; hash content only when mtime/size missing, mismatch, or full rebuild requires refresh. Persist real FS mtime and optional `file_state.size`.
2. **Conditional backfill** — Call `backfillUnambiguousTargets` only when code specialist wrote dirty artifact ids, `--full`, or `--repair-targets` / MCP `repairTargets`.
3. **Batch file_state** — Add `setFileStatesBatch` (single transaction); stamp content-dirty paths and meta-refresh paths (size null / mtime|size mismatch) in one commit.
4. **Walk caps** — Enforce `indexing.maxFileSize` and skip null-byte binaries (stamp `BINARY_FILE_SENTINEL` so warm walks meta-match without re-read).
5. **SQLite open PRAGMAs** — On `ArtifactStore.open`: `busy_timeout=10000`, `synchronous=NORMAL` (WAL already). `cache_size` **not** set (no local benefit evidence).
6. **Phase telemetry** — `index_run` payload includes `walkMs`, `hashMs`, `parseMs`, `writeMs`, `backfillMs`, plus `hashedCount` / skip counts / `backfillRan`.

Schema: `file_state.size INTEGER` (nullable); migration via `ALTER TABLE` when missing. Store FS mtime (ms) in `file_state.mtime`.

## Non-goals

- `worker_threads` parse pools / Bottleneck
- Renames to IndexCoordinator / FileScanner / parallel indexer stacks
- Embedding queue workers, reclaim, or embeddings investment (DEFER)
- FTS tokenizer / camelCase split overhaul
- Atomic `UPDATE RETURNING` job claims or `index_job_files` table
- VACUUM / aggressive `optimize`
- Changing MCP tool count or search ranking

## Phases

- [x] Phase 1 — Schema + ports: `file_state.size`; `getFileStates` returns mtime/size; `setFileStatesBatch`; migration-safe `CREATE`/alter path
- [x] Phase 2 — Walk: mtime/size short-circuit before content hash; maxFileSize + null-byte/binary skip; persist real FS mtime/size on stamp
- [x] Phase 3 — Orchestrator: conditional `backfillUnambiguousTargets`; batch file_state stamp; phase timers on `index_run` telemetry
- [x] Phase 4 — SQLite open PRAGMAs (`busy_timeout`, `synchronous=NORMAL`; `cache_size` skipped)
- [x] Phase 5 — Validation: unit tests + alora-plus warm/1% dirty benches; CONTINUITY refreshed

## Exit criteria

- Warm incremental with zero dirty files does **not** content-hash the whole tree (mtime/size match short-circuit) and does **not** run backfill unless repair/full/code-write.
- Dirty detection still correct when content changes with same size (hash still runs on mtime or size change; document clock-skew / touch-without-change behavior).
- `setFileStatesBatch` used for stamp path; no per-file auto-commit loop for normal index.
- Walk skips oversize / null-byte binaries aligned with text caps.
- `index_run` telemetry includes `walkMs`, `hashMs`, `parseMs`, `writeMs`, `backfillMs`.
- `npm test` green; focused tests for dirty selection + conditional backfill.
- Optional benchmarks recorded under `tools/search-quality/runs/adr-0030-latency-bench.json`.

## Acceptance criteria (concrete)

| Scenario | Expectation |
|----------|-------------|
| Warm noop (no file changes) | Fast walk; hash work ~0 or only missing-state files; `backfillMs` ≈ 0 / skipped; file_state unchanged hashes |
| ~1% dirty | Hash/parse/write only dirty set; batch file_state; backfill only if code wrote |
| Cold `--full` | Full hash/parse allowed; backfill runs; PRAGMAs applied on open |
| Repair | Explicit flag/path still runs backfill without requiring dirty code writes |

## Files likely touched

- `src/infrastructure/sqlite/schema.sql`
- `src/infrastructure/sqlite/artifact-store.ts`
- `src/infrastructure/indexing/index-orchestrator.ts`
- `src/domain/ports.ts` / `src/infrastructure/utils.ts`
- `src/adapters/cli/main.ts` / MCP index handler (`repairTargets`)
- `test/unit/indexer-latency.test.ts`

## Validation plan

1. `node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0030`
2. Focused unit tests: mtime/size short-circuit; hash on mismatch; conditional backfill matrix; batch stamp
3. `npm test`
4. Manual: alora-plus warm noop + 1% touch (`tools/search-quality/runs/adr-0030-latency-bench.mjs`)

## Pending decisions and gaps

### Core pending

- Repair flag surface — **done:** CLI `--repair-targets` + MCP/index API `repairTargets`.
- First run after upgrade (no `size` / null size) forces one-time hash + meta stamp — **done**, acceptable.

### Open questions

- Modest `cache_size` default — **skipped** (no measured need).

### Nice-to-have

- Skip counts in telemetry — **done** (`skippedOversize`, `skippedBinary`).

## Consequences

- Faster warm and lightly dirty indexes on large repos (alora-plus).
- Slightly more schema/port surface (`size`, batch API, binary sentinel).
- Backfill no longer “always on”; repair path documented (`--repair-targets`).
- Unlocks measurement for ADR-0031 follow-ons.

## Benchmarks (alora-plus, 2026-07-30)

See `tools/search-quality/runs/adr-0030-latency-bench.json`.

| Run | wallMs | hashedCount | dirtyFiles | parseMs | writeMs | backfillMs |
|-----|--------|-------------|------------|---------|---------|------------|
| warm-noop | ~1581 | 85* | 85* | 23 | 4 | 0 |
| dirty-1pct-touch | ~1094 | 128 | 0 | 0 | 25 | 0 |

\*Residual ~85 generated WebUI template JS paths under `AloraWebApp.WebUI/Scripts/templates/js/` keep content-hash churn between runs (env), not a short-circuit miss on stable files. Cold `--full` not re-run (optional; heavy by design).

## Next-session prompt

1. **Starting state** — ADR-0030 Implemented; metrics available for ADR-0031 Phase 0.
2. **Session objective** — ADR-0031 Phase 0 triage only; skip follow-ons if 0030 sufficient.
3. **Core pending** / **Open questions** / **Nice-to-have** — Residual generated-asset dirty; same-mtime content replace risk.
4. **Exit criteria** — 0031 phases done or skipped with rationale; CONTINUITY updated.
