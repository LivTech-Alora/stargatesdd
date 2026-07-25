# ADR-0013: Incremental index edge/artifact correctness, Alora SQL call-site extraction, lean search/ops signals

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-25 |

## Context

Verified facts (code SoT):

- `writeBatch` in `src/infrastructure/sqlite/artifact-store.ts` upserts artifacts and **only INSERTs edges** — no `DELETE FROM edges`; reindex of dirty files duplicates relations.
- Artifacts are removed only via `removeByPaths` (deleted files, ADR-0008); symbols deleted *inside* a still-present file can orphan.
- Alora SQL today: regex on method body (`src/specialists/code/enrichers/alora/sql-candidates.ts` + loop in `src/specialists/code/enrichers/alora/index.ts`).
- Search already supports `mode: lexical|semantic|hybrid`; embeddings optional via config; hybrid soft-fails empty semantic.
- One DB per repo (ADR-0001); dangling `target_id=null` OK; **never** open/write `aloradatabase` index from the code enricher.

SQL enricher improvements would multiply bad edges if inserts stay additive — index correctness must land first.

## Decision

Three sequential phases: (1) replace edges + reconcile artifacts on dirty paths; (2) Alora SQL structural extraction from call-sites; (3) lean hybrid coverage signal + compact ranking explain. One ADR workstream; parking lot lives in this file (append-only). No new MCP tools.

## Non-goals

- messIA FTS/RRF import or search merge
- Embedding worker parallelism
- Discovery config YAML
- `db` specialist
- New MCP tools
- Opening / writing a second DB (`aloradatabase`) from the code enricher
- CLI `search` command (parking)
- Hash-all-files optimization, filesystem snapshot sharing, discovery scoring (Phase 1)
- Resolving SQL names to aloradatabase; Repository-name-only as sole filter (Phase 2)
- Discovery cache, parallel embedding drain, alpha fusion (Phase 3)

## Phases

### Phase 1 — Index correctness (edges + intra-file artifact reconcile)

**Why first:** SQL enricher improvements multiply bad edges if inserts are additive.

**Touch:** primarily `src/infrastructure/sqlite/artifact-store.ts`; tests under existing sqlite/index fixtures; possibly thin helper used by `src/infrastructure/indexing/index-orchestrator.ts` if path lists must be passed.

- [x] For each dirty `path` in a `writeBatch` (or explicit dirty path set), **delete existing edges** whose `source_id` belongs to artifacts on those paths (before re-inserting batch edges).
- [x] Reconcile artifacts for dirty paths: after upserting batch artifacts for a path, **delete artifacts** on that path+source that were **not** in the batch (orphans from renamed/removed symbols). Cascading cleanup must not leave dangling FTS/embedding rows (match existing delete patterns in `removeByPaths`).
- [x] Transaction stays atomic (same `db.transaction` pattern).
- [x] Tests: reindex same file twice → edge count stable; remove a method → artifact gone; `npm test` green.
- [x] Local commit: `fix(index): replace edges and reconcile artifacts on dirty paths`.

**Explicitly NOT in Phase 1:** hash-all-files optimization, filesystem snapshot sharing, discovery scoring.

### Phase 2 — Alora SQL structural extraction (call-sites)

**Why second:** high Alora product value once graph writes are correct.

**Touch:** `src/specialists/code/enrichers/alora/index.ts`, `src/specialists/code/enrichers/alora/sql-candidates.ts` (refactor or replace); C# tree walk using `treeRoot` already available to enrichers; fixtures under alora enricher tests.

- [x] Prefer **AST/call-site** extraction: known APIs (at least patterns covering `CommandSolver` / common execute helpers) + string literals; normalize `[dbo].[Payer_Delete]` → `Payer_Delete`.
- [x] Keep confidence `calls-sql-strong` / `calls-sql`; allow weak path for remaining high-signal literals if needed — document here when implemented.
- [x] Optional evidence in edge/artifact metadata JSON (callee, literal, confidence) — no cross-repo `target_id`.
- [x] Dangling edges only (`target_id` null when target absent).
- [x] Fixtures for: bracketed dbo name; `CommandSolver(..., "[dbo].[PRC_...]")`; string assign / `exec ...` cases that matter; reduce obvious FP like `FK_*` where confidence already weak.
- [x] Tests + `npm test`; local commit: `feat(alora): extract SQL names from call-sites`.

**Implemented notes (Phase 2):**
- Primary: tree walk of `invocation_expression` / `object_creation_expression` for known callees (`CommandSolver`, `Execute*`, `SqlCommand`, …) + string literals; also strong-only (`PRC_*` / `FN_*`) bracketed/EXEC literals elsewhere in the tree.
- Weak path: method-body scan limited to `PRC_*` / `FN_*` (skips `FK_*` and other underscore noise).
- Evidence: confidence encoded via relation (`calls-sql-strong` vs `calls-sql`); edges table has no metadata column — callee/literal JSON deferred to parking lot.

**Not in Phase 2:** opening second DB; resolving to aloradatabase; Repository-name-only as sole filter (may be boost, not gate).

### Phase 3 — Lean search/ops (lexical-first signal + compact ranking explain)

**Why last:** UX/token wins on a trustworthy index; smallest code surface.

**Touch:** `src/infrastructure/retrieval/sqlite-retrieval.ts` / `src/application/search.ts` / hit shape in ports; avoid new MCP tools.

- [x] When `mode=hybrid` and semantic list is empty (no embeddings / coverage zero), behavior stays useful (lexical-dominated) and response includes a clear **signal** (e.g. `semanticSkipped` or `embeddingsCoverage`) so agents do not assume hybrid vectors ran.
- [x] Minimal ranking explain on hits: reuse/extend `matchedBy`; add lean fields only if cheap (e.g. lexical vs semantic vs fused) — **token-first**, no verbose dumps.
- [x] No messIA wiring; document deferred items in Parking lot.
- [x] Tests for empty-embedding hybrid; `npm test`; local commit: `feat(search): hybrid coverage signal and lean rank explain`.
- [x] **Close ADR:** move to `docs/Archive/adr/`, update adr README + CONTINUITY, **doc-keeper**, **push** all phase commits.

**Implemented notes (Phase 3):**
- Hybrid empty-semantic path returns lexical hits with `semanticSkipped: true` and `embeddingsCoverage` (0..1).
- Hits carry lean `rankChannel`: `lexical` | `semantic` | `fused` plus existing `matchedBy`.

**Not in Phase 3:** CLI `search` command (parking), discovery cache, parallel embedding drain, alpha fusion.

## Exit criteria

- All three phases checked `[x]`
- `npm test` green after each phase and at close
- No skills-graph runtime dependency; seven MCP tools unchanged
- Never open/write `aloradatabase` from the code enricher
- This ADR moved to `docs/Archive/adr/` with Status: Implemented; `docs/adr/README.md` + `docs/CONTINUITY.md` refreshed; doc-keeper run; phase commits pushed

## Parking lot

Append-only during phases. Seeded deferred items:

- messIA EmbeddingProvider (beyond Ollama default)
- messIA FTS/RRF import / search merge
- ANN / vector index upgrades
- Hash prefilter by extension union
- Discovery score from LANGUAGES
- Alpha fusion for hybrid ranking
- CLI `search` command
- Discovery cache
- Parallel embedding drain
- Embedding worker parallelism
- Filesystem snapshot sharing / hash-all-files optimization
- Repository-name-only as sole SQL filter (may be boost later, not gate)
- Phase 1 note: dirty paths inferred from batch artifacts + edge `sourcePath` (no orchestrator dirty-path argument); revisit only if a dirty file can produce an empty batch for that path while orphans remain.
- Phase 1 gap: edges whose `source_id` is off-path but `target_id` points at a dirty-path artifact are not replaced (only SET NULL when orphan artifacts delete); acceptable for current collectors.
- Phase 2: edge evidence JSON (callee/literal) deferred — `edges` has no metadata column; confidence remains relation-encoded.
- Phase 2: expanding known-callee list beyond CommandSolver/Execute*/SqlCommand family as real Alora APIs surface.
- Phase 3: CLI `search` still deferred; alpha fusion / parallel embedding drain / discovery cache unchanged in parking.
- Phase 3: optional hit-level score breakdown beyond `rankChannel`+`matchedBy` deferred (token budget).

## Next-session prompt

1. **Starting state** — ADR-0013 Implemented (archived); `npm test` green; seven MCP tools unchanged; SoT = `src/`; skip `docs/Archive/` and skills-graph unless asked; DB grill remains “not yet” unless user says go
2. **Session objective** — Pick next backlog item (no pending ADR under `docs/adr/`); do not open a `db` ADR until user says go
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** (deferred grill) `db` specialist decision when user says go; `search_global` explicit multi-repo
   - **Open questions:** retrieval ranking for SP lookup from `alora-plus`; embeddings budget for large Alora indexes
   - **Nice-to-have:** parking-lot items (messIA embeddings, ANN, alpha fusion, CLI search)
4. **Exit criteria** — Chosen backlog item delivered with tests; live docs/CONTINUITY updated; no silent cross-repo; seven MCP tools unchanged
