# Database specialist — research scaffold

**Status:** Superseded as execution plan by **[ADR-0035](../adr/0035-database-specialist-ssdt-lexical-graph.md)** (Pending — next product cut). Keep this file for motivation / boundary notes; **do not implement from here** — follow the ADR phases.  
**Date:** 2026-07-30 (plan promotion 2026-07-31)  
**Architect: NOW via ADR-0035** — lexical `db` + SSDT `dbo` schema graph. Companion: [ADR-0036](../adr/0036-ef6-entity-graph-enricher.md) (EF entity enricher). Live SQL inside indexer remains **REJECT v1**; offline catalog JSON optional (0035 Phase 6).

**Non-goals for this document:** live MCP tool (until 0035 Phase 5), embeddings, `stargate_answer`, live SQL Server from the indexer, Archive as SoT.

---

## 1. Problem / motivation

Operators and agents often need **SQL object retrieval** (stored procedures, views, functions, table DDL) alongside **application code**. Today StarGate offers only:

| Vertical | What it indexes | What SQL-related work it can do |
|----------|-----------------|----------------------------------|
| `code` | Parsed symbols (C#, VB, JS/TS, …) + enricher edges | Finds **call sites** of `PRC_*` / `FN_*` via Alora SQL pass; edges are often **dangling** (`target_id` null) because no SP artifact exists |
| `text` | File FTS corpus | May include `.sql` as opaque text if collected; no typed SP/view artifacts, no SQL-aware ranking or graph kinds |

**alora-plus motivating examples (read-only peek):**

- **In-repo scripts:** `AloraWebApp.DataLayer/ScriptSQL/` — ~31 `.sql` files (procedures such as `PatIns_Delete`, many `View_*` scripts). Not a full production schema dump; still a real lexical target for “what does this object do?”
- **Call-site density:** DataLayer repositories invoke hundreds of `[dbo].[PRC_*]` / `FN_*` names via `CommandSolver` / `SqlCommand` (e.g. `SummaryRepository` → `PRC_GET_OASIS`, claim-generation `PRC_GET_*_CLAIM_GENERATION`, undelete `PRC_GET_DELETED_*`). Live query reference already spot-checks this under **code** only ([`guides/alora-plus-lexical-query-reference.md`](../guides/alora-plus-lexical-query-reference.md) § DB boundary — “no `db` specialist”).
- **Gap:** Enrichers answer “which C# method calls `PRC_X`?” They do **not** answer “show definition / params / body of `PRC_X`” unless the text specialist happens to hit a script file and the operator knows to search `text`.

Product cut remains lexical search + graph neighbors for **code/text**. A database specialist is a **parked vertical**, same bucket as UI/Docs specialists in [`CONTINUITY.md`](../CONTINUITY.md).

---

## 2. How specialists work today (SoT: `src/`)

### Port

[`Specialist`](../../src/domain/ports.ts): `id`, `capabilities`, `detect`, `collect`, `searchRankedResult`.

### Registration

[`createStarGateContext`](../../src/infrastructure/composition.ts) constructs exactly two specialists and injects [`SqliteRetrievalEngine`](../../src/infrastructure/retrieval/sqlite-retrieval.ts):

```ts
const specialists: Specialist[] = [code, text];
```

### Identity / MCP

- [`SpecialistId`](../../src/domain/types.ts) = `'code' | 'text'`
- MCP `stargate_search` / `stargate_index` enums mirror that pair ([`adapters/mcp/server.ts`](../../src/adapters/mcp/server.ts))
- Search routes: [`SearchUseCase`](../../src/application/search.ts) → `specialist.searchRankedResult` (vertical; pass `repo` when multi-unit)
- Index: [`IndexUseCase`](../../src/application/index.ts) + [`IndexOrchestrator`](../../src/infrastructure/indexing/index-orchestrator.ts); default `specialistIds` = text + applicable code ([`defaultIndexSpecialistIds`](../../src/infrastructure/discovery/repo-discovery.ts))

### Collect → store

- **Code:** walk language extensions → parse → enrichers → `ArtifactRecord` / `EdgeRecord` with `source: 'code'`
- **Text:** walk text-ish files → `textSnippets` → `text_fts` (separate from artifact FTS)
- Lexical artifact search filters `a.source = ?` ([`lexicalSearch`](../../src/infrastructure/retrieval/sqlite-retrieval.ts)); a future `db` specialist would use `source: 'db'` the same way

### Schema (reuse, do not fork)

Same per-repo sqlite ([`schema.sql`](../../src/infrastructure/sqlite/schema.sql)): `artifacts` / `artifacts_fts` / `edges` / `file_state`. One DB per repo (ADR-0001). No parallel index stack.

---

## 3. Boundary vs code specialist + SQL enrichers

### What already exists (keep; do not duplicate)

| Piece | Role |
|-------|------|
| Alora SQL pass [`sql-candidates.ts`](../../src/specialists/code/enrichers/alora/sql-candidates.ts) | From **C# AST/body**, emit `calls-sql-strong` (`PRC_*`/`FN_*`) and `calls-sql` (weaker names at known execute APIs) |
| [`ALORA_RELATIONS`](../../src/specialists/code/enrichers/alora/relations.ts) | Relation string constants |
| [`docs/guides/code-enrichers.md`](../guides/code-enrichers.md) | Enrichers augment **code**; never open a second DB; edges may stay dangling by `target_name` |

Enrichers are **not** a specialist. They do not collect `.sql`, do not own search ranking for schema objects, and must not become a second MCP tool.

### What a `db` specialist would own (and code must not absorb)

- Collect **SQL scripts / schema dumps** into typed artifacts (`procedure`, `view`, `function`, `table`, …)
- Lexical search vertical `specialist=db` over those artifacts
- Optionally supply **resolvable targets** so existing `calls-sql*` edges get `target_id` via name match (same `backfillUnambiguousTargets` / neighbors path — no new neighbor tool)

### What NOT to duplicate

- Do **not** re-implement CommandSolver / call-site extraction inside `db`
- Do **not** move SQL call-site logic out of Alora enrichers into `db`
- Do **not** open live SQL Server / `aloradatabase` at index time for the first cut (file-based scripts only)
- Do **not** index `.sql` as fake C# symbols under `code` just to avoid a specialist — that pollutes code goldens and ranking
- Do **not** add Codegraph aliases or a seventh MCP tool without a closed ADR

### Clear split

```
code + alora SQL enricher  →  “who calls PRC_X?”  (edge from method → name)
db specialist (future)     →  “what is PRC_X?”   (artifact for definition)
neighbors / target backfill →  join when names match
```

---

## 4. Proposed specialist surface (KISS)

**Id:** `db` (preferred; short, parallel to `code`/`text`). Avoid `sql` if it confuses with enricher relations.

**Capabilities (v1):** `{ lexical: true, semantic: false, graph: true }` — graph only as **artifact endpoints** for existing call edges; no multi-hop explore-lite investment.

**Index inputs (v1 — file lexical only):**

- Extensions: `.sql` (primary)
- Optional later: `.prc` / vendor dumps if a real repo needs them (ADR when proven)
- Roots: same index-unit / mount walk as code/text (ADR-0032 mounts apply to parent sqlite)
- Profile/exclude: reuse `text-exclude` / ignoreDirs; do not invent a second exclude format until needed
- **No** live DB connection; **no** embeddings queue requirement (leave queue wiring alone; product cut keeps embeddings DEFER)

**Artifact kinds (suggested):**

| `type` | Detection (simple) |
|--------|--------------------|
| `procedure` | `CREATE PROCEDURE` / `CREATE PROC` |
| `function` | `CREATE FUNCTION` |
| `view` | `CREATE VIEW` |
| `table` | `CREATE TABLE` (optional v1; skip if noise) |
| `sql-script` | fallback whole-file when no CREATE match |

`name` = normalized object name (strip `[dbo].` / brackets — align with `normalizeSqlObjectName` in sql-candidates).  
`source` = `'db'`.  
`body` = object text or file slice for FTS.  
`path` = repo-relative (mount-encoded when mounts exist).

**Search mode:** **lexical only** if ever built (same product-cut stance as MCP search after ADR-0025). No semantic/hybrid operator mode; no QueryNormalizer investment specific to SQL.

**Detect:** score on `.sql` count / `ScriptSQL`-like markers; threshold consistent with other specialists so discover can list `db` when present.

**Default index:** **opt-in** initially (`specialistIds` includes `db`, or profile flag). Do **not** silently add `db` to every `stargate_index` default until measured cheap and useful — protects alora-plus warm index times (ADR-0030).

---

## 5. Scaffolding steps (implement later — phased)

Ordered for smallest reversible diffs. **Do not start until user greenlights an ADR.**

| Phase | Work | Likely touch points |
|-------|------|---------------------|
| **0** | This research + CONTINUITY park (done here) | `docs/design/`, `docs/CONTINUITY.md` |
| **A** | ADR: add `db` specialist (lexical file scripts; MCP enum deferred or internal-only) | `docs/adr/00xx-…`, validate via adr-orchestrator |
| **B** | Domain: extend `SpecialistId`; artifact uniqueness still `UNIQUE(path, name, source)` | `src/domain/types.ts`, ports unchanged shape |
| **C** | `DbSpecialist` stub: `detect` + `collect` (regex/CREATE parse KISS) + `searchRankedResult` → `lexicalSearch(..., 'db')` | `src/specialists/db/*` (mirror text/code layout) |
| **D** | Wire composition + discovery scoring + orchestrator specialist list | `composition.ts`, `repo-discovery.ts`, index defaults **opt-in** |
| **E** | Optional: db-lexical ranking (exact name boost for `PRC_*`) | new `db-lexical-ranking.ts` or thin reuse of code ranking helpers |
| **F** | Edge join: ensure `calls-sql*` `target_name` matches db artifact `name` so backfill/neighbors resolve | enricher normalize already; verify with alora-plus goldens D1–D3 style probes |
| **G** | Tests: unit collect fixtures + one alora ScriptSQL golden | `test/unit/…`, `tools/search-quality/` |
| **H** | MCP / CLI enum **only after ADR** — list `db` on search/index **or** keep internal CLI-only until dogfood | `adapters/mcp/server.ts`, CLI index flags, pack:smoke tool schemas |
| **I** | Docs: operator guide section; update query reference “db specialist” when live | `docs/guides/…` |

**Internal-only path (recommended before operator MCP):** implement B–G behind composition + CLI `index --specialistIds db` without changing MCP zod enums. Operators keep six-tool surface until a dedicated ADR expands it.

**Explicit forever-outs unless reprioritized:** embeddings for SQL bodies; answer/messIA synthesis of schema; live SQL Server crawl; explore-lite multi-hop over SQL-only graphs.

---

## 6. MCP / product-cut impact

| Concern | Stance |
|---------|--------|
| Six-tool MCP (discover, index, search, grep, neighbors, status) | **Unchanged** until ADR + explicit approval |
| Listing `specialist: "db"` on search/index | **DEFER** — requires ADR (north-star: no new MCP surface without ADR; expanding enum is still a contract change) |
| `stargate_answer` / embeddings / hybrid | **DEFER / do not reopen** |
| Neighbors | No new tool; resolved `target_id` on existing `calls-sql*` is enough |
| Satellite mounts (0032–0034) | Execute **first**; db specialist must not derail mount work. Later, ScriptSQL under parent or mounted classic DB scripts share parent sqlite |

**Architect line for any future ADR:**  
`Architect: DEFER product until mounts/ranking ADRs settle; NOW only if user prioritizes SQL definition retrieval over pending 0032–0034 — lexical file scripts only, no live DB, no embeddings/answer.`

---

## 7. Risks and open questions

**Risks**

- **Corpus incompleteness:** in-repo `ScriptSQL` ≠ full server catalog; many `PRC_*` call sites will still dangle until scripts or a later dump source exists.
- **Name collisions / overloads:** same procedure name in multiple files; `UNIQUE(path, name, source)` helps but search ranking must prefer exact name.
- **Index cost:** parsing every `.sql` on large dumps; keep opt-in and size caps aligned with text specialist.
- **False CREATE parses:** GO batches, brackets, dynamic SQL — keep v1 regex humble; prefer precision over coverage.
- **Scope creep:** UI/Docs specialists, plugin loaders, live DB — refuse unless separate ADR.
- **Product distraction:** implementing `db` before ADR-0032–0034 hurts mount/graph dogfood.

**Open questions (resolve in ADR intake, not here)**

1. Default index: always-off vs profile `alora` opt-in vs detect-threshold auto?
2. Should `table` artifacts be v1 or deferred (ScriptSQL is view/proc-heavy)?
3. Mount classic DB script trees separately from AloraBP/AloraDL source mounts?
4. Normalize names to upper-case for edge join, or preserve case and rely on SQLite collation?
5. First ADR: specialist-only internal, or specialist + MCP enum in one change?

---

## 8. Prior parking (live docs only)

- [`CONTINUITY.md`](../CONTINUITY.md) — Known gaps / DEFER: “Parking: DB / UI / Docs specialists…”
- [`docs/adr/README.md`](../adr/README.md) — no pending DB specialist ADR; LLM/embeddings DEFER table only
- [`guides/alora-plus-lexical-query-reference.md`](../guides/alora-plus-lexical-query-reference.md) — DB probes are **code specialist only**
- [`guides/code-enrichers.md`](../guides/code-enrichers.md) — SQL pass boundary; no second DB

Historical grill notes exist under Archive; **not** used as SoT here. Prefer this design note + `src/` when implementing.

---

## 9. Decision summary

| Item | Decision |
|------|----------|
| Product cut | **DEFER** listing / shipping as operator specialist |
| This work | **NOW research** scaffold only |
| If built later | Lexical-first file scripts; reuse artifact/edge schema; enrichers stay call-site owners |
| Embeddings / answer | **Out** |
| Next gate | User greenlights ADR (recommended first ADR below) |

**Recommended first ADR when greenlit:**  
“Add optional `db` specialist: lexical index of `.sql` scripts into `artifacts` with `source=db`; opt-in index; reconcile `calls-sql*` targets by name; **MCP enum deferred or Phase N**; no live DB; no embeddings/answer.”
