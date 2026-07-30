# ADR-0015 — Alora-plus code manual validation

**Status:** Implemented  
**Date:** 2026-07-26  
**Closed:** 2026-07-28  
**Architect:** NOW (closeout) for lexical validation evidence — aligns with Beta = search without LLM. All LLM / embeddings / answer items in gaps below are **DEFER** (post Beta; eval local LLM later only if worth it).

## Objective

Refine and validate the `code` index for `C:\Repo\alora-plus` with the `alora` profile, lexical retrieval only, and no dependency on `aloradatabase`.

## Context

ADR-0014 introduced pass-oriented Alora enrichment and focused fixtures. A real-repository validation is required to measure discovery, indexing, lexical retrieval, and relation precision before expanding the architecture. StarGate still requires its per-repository SQLite index for artifacts, edges, and FTS; "no DB" here means no `db` specialist and no `aloradatabase` join.

## Decision

- Validate from general health checks toward specific Alora relation spot-checks.
- Set `STARGATE_CODE_PROFILE=alora`.
- Disable embeddings explicitly and use lexical search only.
- Keep the index at `C:\Repo\alora-plus\.StarGate-SDD\index.sqlite`.
- Do not mutate `alora-plus` source for incremental validation unless a safe temporary edit is fully reverted.
- Absorb only minimal enricher fixes demonstrated by a failing fixture or real-repository spot-check.

## Non-goals

- Embeddings or Ollama
- A `db` specialist or indexing/joining `aloradatabase`
- `search_global`
- External enricher plugins
- messIA answer generation

## Phases

- [x] Phase 1 — Build and run the full unit suite, including enricher fixtures.
- [x] Phase 2 — Discover the workspace and verify repository/status routing.
- [x] Phase 3 — Index `alora-plus` with the Alora profile and embeddings disabled.
- [x] Phase 4 — Exercise lexical `code` search and raw grep.
- [x] Phase 5 — Inspect `exposes-endpoint`, `calls-sql-strong`, `interface-binding`, and `calls-action` neighbors.
- [x] Phase 6 — Verify repeat/incremental indexing without persistent source mutation.
- [x] Phase 7 — Spot-check SQL and MVC precision; absorb only demonstrated minimal fixes.

## Manual validation results

### Automated baseline

- Node 22.23.1 was used because the installed `better-sqlite3` binary targets ABI 127; the shell had no `node` command and Cursor's bundled Node 24 uses ABI 143.
- `npm run build` equivalent (`tsc` plus the asset-copy script) passed.
- `vitest run`: 5 files, 42 tests passed.
- The first built CLI start exposed missing runtime SQL assets. `scripts/copy-queries.mjs` now copies both `schema.sql` and `telemetry-schema.sql`.

### Workspace and indexing

- Configuration was explicit: profile `alora`, `embeddings.enabled=false`, default search mode `lexical`, telemetry disabled.
- Discovery identified `alora-plus`: 7,079 source files and 1,259 text/doc files; `code` and `text` were inferred.
- Full code index completed: 15,738 files visited, 10,103 parsed, 141,081 final artifacts, lexical ready, semantic not ready.
- The embedding queue contains pending artifact IDs because artifact writes enqueue them, but no embedding job ran: 0 embeddings stored, 0 done, 0 failed.

### Retrieval and relations

- Lexical searches returned representative results for `CommandSolver PRC_GET_OASIS`, MVC controllers, Ninject, and `$.url`; raw grep returned five `PRC_GET_OASIS` hits at the requested limit.
- Persisted relation counts: 4,333 `exposes-endpoint`, 257 `calls-sql-strong`, 109 `calls-sql`, 10,153 `calls-action`, and 42 `interface-binding`.
- Neighbor checks returned representative edges for `/Account/Login`, `PRC_GET_CARE_CONNECTS`, `IDbCommand -> SqlCommand`, and `Phrase.Index`.
- The CLI exposes discover/index/status only. Search, grep, and neighbors were exercised through the same application context used by MCP, with lexical mode and embeddings disabled explicitly.

### Incremental behavior and precision

- An unchanged incremental run visited 15,738 files and parsed/wrote 0; no `alora-plus` source was modified.
- SQL spot-check: no `FK_*` or `IDENTITY_INSERT` edge survived; representative strong edges were `PRC_*` call sites.
- MVC and JavaScript samples resolved to plausible routes/actions.
- The first real index had no persisted `interface-binding` edges because their interface source names had no artifacts. The Ninject pass now emits a small `binding` artifact, a focused test covers it, and a full reindex produced 42 persisted bindings.

### Closeout evidence (2026-07-28)

- Golden harness: **18/18** (`tools/search-quality/goldens-alora.json`) after code lexical re-ranking (`packages/` vendor penalty) and golden calibration; triage in [`tools/search-quality/runs/alora-triage-after.md`](../../../tools/search-quality/runs/alora-triage-after.md).
- `npm test`: **102/102** green; self-dogfood goldens **10/10**; `npm run pack:smoke` pass (ADR-0017 CLOSEOUT).
- Beta lexical exit items 1–5 human-validated via Claude Code (Phases 1–6, [`zero-to-operator-test.md` §4.0b](../../guides/zero-to-operator-test.md)).

## Exit criteria

All met (2026-07-28):

- [x] `npm run build` and `npm test` pass.
- [x] Discovery and status identify `alora-plus` and its per-repository index.
- [x] A full/repeat index completes with the `alora` profile and embeddings disabled.
- [x] Lexical search and grep return representative C# and JavaScript results.
- [x] Representative Alora relation types are observable and spot-checked.
- [x] Any absorbed precision fix has a focused regression test.
- [x] Results recorded; ADR moved to `docs/Archive/adr/`.

## Deferred (post-close)

- CLI search/grep/neighbors parity — backlog item.
- Disabled embeddings suppress queue creation — **DEFER** (LLM/embeddings path).
- Edge evidence metadata — nice-to-have under future ADR.
