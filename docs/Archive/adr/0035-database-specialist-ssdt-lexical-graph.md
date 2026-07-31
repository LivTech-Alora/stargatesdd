# ADR-0035 — Database specialist (SSDT lexical + schema graph)

**Status:** Implemented  
**Date:** 2026-07-31  
**Architect: NOW — next product cut** — lexical `db` vertical + schema-graph neighbors from file-based SSDT under `dbo/` (own index unit). Improves retrieval of SQL definitions and FK/table graphs; resolves dangling `calls-sql*` targets. No live SQL Server inside the indexer for v1; no embeddings/answer; MCP enum expansion only after internal CLI dogfood.

## Objective

Ship an optional **`db` specialist** that:

1. Collects `.sql` scripts (primary root: in-tree **`dbo/`** under the aloradatabase index unit — Tables first) into `artifacts` with `source: 'db'`.
2. Parses DDL enough to emit typed artifacts (`table`, `procedure`, `function`, `view`, `type`, …) and **FK edges** for `stargate_neighbors`.
3. Joins existing Alora `calls-sql` / `calls-sql-strong` edges to those artifacts by normalized name.
4. Exposes search as `specialist=db` (CLI + MCP after Phase 5).

## Context

- Research scaffold: [`docs/Archive/20260731-database-specialist-research.md`](../20260731-database-specialist-research.md).
- Today: only **code** enricher extracts SQL **names** from C# (`sql-candidates.ts`); no SQL artifacts → dangling targets. `PRC_`/`FN_` filter misses many real objects under `aloradatabase`.
- **Index unit (dogfood):** treat `C:/Repo/aloradatabase` as its **own** StarGate root (workspace folder or companion/`extraRoots`) — **not** a walk root under `alora-plus/.StarGate-SDD/mounts.json` (that mistaken dbo mount was removed; plus mounts stay AloraBP/AloraDL only). SSDT path: `Alora Databases/dbo` (Tables, Views, Functions, Types, Stored Procedures). Optional per-repo `text-exclude.json` on aloradatabase for sibling noise (`Scripts`, `Snapshots`, …) when that repo is indexed.
- Evidence: SSDT table scripts already contain `CREATE TABLE` + `FOREIGN KEY … REFERENCES` (inline and `ALTER TABLE … ADD CONSTRAINT`). That is enough for a **file-based** schema graph without opening SQL Server.
- Companion workstream (entities ↔ tables): [ADR-0036](./0036-ef6-entity-graph-enricher.md).
- Product cut prior art: ADR-0025 (lexical MCP), ADR-0026 (graph neighbors), ADR-0032/0033 (classic satellite mounts — not for dbo).

## Decision

| Decision | Choice |
|----------|--------|
| Specialist id | `db` |
| Index source of truth (v1) | **Files** under the aloradatabase index unit — prefer `Alora Databases/dbo/Tables` then other `dbo/*` |
| Live SQL Server in indexer | **Out of v1** (credentials, non-repro CI, second connection) |
| Optional catalog JSON ingest | **Allowed** as secondary input (PowerShell/sqlcmd **offline** export → JSON → collect). Same edge shape as DDL parse |
| Artifact `source` | `'db'` |
| Graph relations (v1) | `references-table` (FK child→parent); reuse neighbors inbound/outbound |
| Call-site ownership | Stays in **code** Alora SQL pass; `db` only supplies resolvable targets |
| Default index | **Opt-in** (`specialistIds` includes `db` or profile flag) until measured cheap |
| MCP `specialist: "db"` | **Phase 5 done** — enum on search/index (six tools unchanged) |
| Embeddings / answer / hybrid | **DEFER** (unchanged product stance) |
| **`dbo/Types` policy (NOW)** | **Include** when `CREATE TYPE` parses to artifact `type: type`; **skip** script-only files under `Types/` (no CREATE TYPE). Folder hint `/types/` → `type` only after CREATE or typed promotion — never index opaque Types noise as `sql-script`. |

### PowerShell / live catalog (improvement opportunity)

A script that queries `sys.foreign_keys` and writes `db_grafo.json` is **valuable as an offline producer**, not as runtime inside StarGate:

| Approach | Architect | Role |
|----------|-----------|------|
| Parse SSDT `dbo/**/*.sql` | **NOW (v1)** | Default, git-reproducible, under aloradatabase own unit |
| Offline JSON catalog (`nodes`/`edges` from `Invoke-Sqlcmd`) | **NOW Phase 6** | Ingest `<repo>/.StarGate-SDD/db-catalog.json` only; fill gaps vs SSDT |
| `Invoke-Sqlcmd` from indexer / MCP | **REJECT v1** | Secrets, host coupling, breaks “one sqlite per repo” purity |

Recommended JSON shape (align with StarGate edges, English keys):

```json
{
  "nodes": ["dbo.ClaimFile", "dbo.AbilityTransmissions"],
  "edges": [
    {
      "fromTable": "dbo.AbilityTransmissions",
      "fromColumn": "ECFNum",
      "toTable": "dbo.ClaimFile",
      "toColumn": "ECFNum"
    }
  ]
}
```

StarGate maps `fromTable`/`toTable` → artifact names + `references-table`. Tooling notes: [`tools/db-catalog/README.md`](../../../tools/db-catalog/README.md).

### Improvement opportunities (capture, do not inflate Phase 1)

1. **Tables-first graph** — highest neighbor value; SPs/views second.
2. **Name normalize once** — share/align `normalizeSqlObjectName` with sql-candidates for join.
3. **Folder hints** — `dbo/Tables` → prefer `table` type even before CREATE parse.
4. **Relax call-site filter after targets exist** — when `db` artifacts present, weak/literal names that match a `db` artifact name can emit/retain `calls-sql` (separate small change in code enricher; own checklist item).
5. **EF bridge (0036)** — `[Table]` / nav / FK annotations → `maps-to-table` / `references-entity`.
6. **Ranking** — exact object-name floor for `db` (mirror code exact-name idea).
7. **Multi-project SSDT** — later index additional SSDT roots (`PhysicianPortal` / `WebGlobal` `dbo`) as own units or extraRoots if needed (same specialist).
8. **Drift report** — optional compare SSDT graph vs imported catalog JSON (ops nice-to-have).

## Non-goals

- Live SQL Server connection from StarGate index/MCP (v1).
- New MCP tool (keep six tools; only extend `specialist` enum when gated).
- Indexing `.sql` as fake `code` symbols.
- Replacing Alora SQL call-site enricher.
- Embeddings, `stargate_answer`, explore-lite multi-hop.
- Full T-SQL parser / execution plans.
- Committing secrets or connection strings.

## Phases

- [x] **Phase 1 — Domain + stub** — Extend `SpecialistId` with `'db'`; add `src/specialists/db/` (`detect`, `collect` walk `.sql`, `searchRankedResult` → `lexicalSearch(..., 'db')`); wire composition **opt-in**; unit smoke. Verify: `npm test` focused + typecheck; no MCP enum yet unless CLI-only path works.
- [x] **Phase 2 — Tables-first DDL graph** — Parse `CREATE TABLE` + `FOREIGN KEY` / `REFERENCES` (inline + `ALTER TABLE`); artifacts `type: table`; edges `references-table`; path under aloradatabase e.g. `Alora Databases/dbo/Tables/…`. Verify: neighbors on a known FK pair (e.g. `AbilityTransmissions` → `ClaimFile`); unit fixtures from real DDL snippets.
- [x] **Phase 3 — Routines + views + name-join** — Collect procedures/functions/views from `dbo/Stored Procedures|Functions|Views`; normalize names (`stripSqlBrackets` / COLLATE NOCASE). **Same-unit:** `backfillUnambiguousTargets` / writeBatch resolve `target_id` against `source=db`. **Cross-repo (ADR-0001):** do **not** mount dbo under alora-plus; companions via `STARGATE_EXTRA_ROOTS` / MCP roots; `stargate_neighbors` fills dangling `calls-sql*` with `path` + `repoPath` + `targetId=xref:…` (edge `target_id` stays null across sqlite DBs). Verify: unit tests + two-repo dogfood probe (`tools/search-quality/runs/adr-0035-probe-calls-sql.mjs`).
- [x] **Phase 4 — Ranking + opt-in defaults** — `src/domain/db-lexical-ranking.ts` exact object-name boost; CLI `--specialistIds db` (always explicit; `profile=alora` does **not** imply db). Dogfood aloradatabase own unit + `text-exclude.json`: full `--specialistIds db` ≈ **5.8s** (`filesTotal` 1111 / `artifactsWritten` 1084); warm ≈ **0.9s** (`dirtyFiles`/parsed 0). Cross-repo neighbors probe: `GetOasisList` → `PRC_GET_OASIS` (`xref:…:341`).
- [x] **Phase 5 — MCP enum** — Add `db` to MCP/CLI search/index enums; update instructions + pack-smoke. Verify: Zod/schema enums include `db`; discover still lists `db` when `.sql` present; six tools unchanged. **Verified 2026-07-31:** unit `mcp-tools` + pack-smoke specialist enum check.
- [x] **Phase 6 — Optional catalog ingest** — Read offline `<repo>/.StarGate-SDD/db-catalog.json` into same edge/artifact model; no live `Invoke-Sqlcmd` in process. Verify: fixture JSON produces `references-table` AbilityTransmissions→ClaimFile (`tools/db-catalog/fixtures/ability-claim-fk.json`).

## Exit criteria

1. `db` specialist exists in composition (opt-in index) with `source: 'db'` artifacts for in-tree `.sql` under the aloradatabase index unit.
2. Table FK graph queryable via `stargate_neighbors` for at least one golden pair from SSDT.
3. ≥1 dangling `calls-sql*` becomes resolvable after `db` index: same-unit → edge `target_id`; cross-repo (plus ↔ aloradatabase) → neighbors name-join with `repoPath` (never by mounting dbo into plus).
4. No live DB credentials required for default path.
5. MCP six-tool surface unchanged; Phase 5 adds `db` to existing specialist enums only.
6. Docs: CONTINUITY + operator note; research doc points here as SoT plan.
7. `npm test` green for new units + no regressed specialist contract tests.

## Pending decisions and gaps

### Core pending

- [x] Confirm MCP Phase 5 in same cut vs CLI-only release. — **Done: MCP enum shipped.**
- [x] Confirm whether `table` PK columns are stored as child artifacts or metadata only (v1: metadata/body preferred — KISS).
- [x] Opt-in trigger: explicit `specialistIds` only (do **not** auto-enable from `profile=alora`).

### Open questions

1. Case normalization for join — **resolved for v1:** SQLite `COLLATE NOCASE` on db name-join (same-unit backfill + companion lookup).
2. Should Types (`dbo/Types`) be v1 or skip? — **resolved:** include CREATE TYPE → `type`; skip script-only under Types/.
3. Multiple SSDT projects (`PhysicianPortal`, …) — separate index units / extraRoots or later? (**later**)
4. Catalog JSON path convention — **resolved:** `<repo>/.StarGate-SDD/db-catalog.json`.
5. Opt-in: keep **explicit** `--specialistIds …,db` (recommend: do not auto-enable from `profile=alora`). — **confirmed**

### Nice-to-have

- Drift report SSDT vs catalog JSON.
- PowerShell sample under `tools/db-catalog/export-fk-graph.ps1` (offline only).
- Relax sql-candidates when db artifact exists (non-`PRC_`/`FN_` names).

## Next-session prompt

1. **Starting state** — ADR-0035 Phases **1–6 done** (uncommitted until user asks to commit). MCP `specialist=db` live. Catalog ingest + Types policy recorded.
2. **Session objective** — Closeout/archive 0035+0036 when dogfood confirmed; or backlog (sql-candidates relax, multi-SSDT units).
3. **Core pending** / **Open questions** / **Nice-to-have** — PhysicianPortal units; drift report; G6 overloads.
4. **Exit criteria** — Archive when phase-closure + tests green; no commit unless asked.

