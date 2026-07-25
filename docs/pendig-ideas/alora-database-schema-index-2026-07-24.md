# Pending idea — Alora database schema index

**Status:** grill / research — **not yet** an ADR (explicit pause 2026-07-25). No implementation scheduled.  
**Date:** 2026-07-24 (updated 2026-07-25)  
**Repos:** aloradatabase (schema SoT); StarGate-SDD for future `db` / hybrid specialist design  
**Constraint reminder:** SoT is `src/`; no skills-graph runtime import; do not treat Archive as SoT.

**Sibling:** [other pendings (StarGate / EF / watcher / search_global)](./alora-db-specialist-other-pendings-2026-07-24.md)  
**ADR:** [ADR-0012](../Archive/adr/0012-alora-db-grill-doc-split.md) (doc split only). **No pending `db` ADR** — user chose **not yet** (2026-07-25).

---

## Why this note exists

Database-related leanings and forks from the Alora DB grill, extracted so a later session can open a pending ADR for a `db` specialist / hybrid (or decide “not yet”) without re-reading platform / EF / watcher notes.

Grill was **incomplete** (user answered/explored forks ad hoc). Locked leanings below vs still open.

---

## Alora database repo (filesystem evidence)

Repo: `C:\Repo\aloradatabase` — one solution, **five** `.sqlproj`s:

1. `Alora Databases\Alora.sqlproj` (main)
2. `AloraDictionary\…`
3. `PhysicianPortal\…`
4. `SandataJobs\…`
5. `WebGlobal\…`

Main SSDT tree `Alora Databases\dbo\`:

| Kind | ~Count |
|------|--------|
| Tables | 444 |
| Stored Procedures | 454 |
| Functions | 91 |
| Views | 34 |
| Types | 6 |

Also: `Scripts\` (Post_Deploy ~303, Seeds, Pre_Deploy, External), `Security\`, `Snapshots\*.dacpac`, `bin`/`obj` noise.

Naming mix: `PRC_*`, `RPT_*`, `SP_*`, `FN_*`, `OASISE_*`, `PatAdm` / `PatAdm_*`.

**FK coverage:** ~213/444 tables have `FOREIGN KEY` / `REFERENCES` in DDL — partial but real (e.g. `PatAdm` → Patient/Office/Pharmacy; `HospiceSkilledNote` → Caregiver/PatAdm/Patient/LivingPOC). Soft refs common (`PhyNum` without FK).

**Wide tables / “horizontal split” (not SQL partition schemes):** e.g. `HospiceSkilledNote.sql` (~530 cols), satellite `HospiceSkilledNote_Sig.sql` (no FK to parent), child tables `HospiceSN*`. Entity logical tree often richer in EF than DDL FKs.

### Proc-name prefix distribution (`dbo\Stored Procedures`, 454 files)

| Prefix | Count |
|--------|-------|
| `PRC_` | 277 |
| `RPT_` | 96 |
| no underscore at all | 25 |
| `IsDocSaved*` | 20 |
| `Export_` / `SP_` / entity-prefixed (`PatAdm_`, `Payer_`, `Patient_`, …) | rest |

### How `alora-plus` calls procs (evidence, 2026-07-25)

**Dominant pattern is not `ExecuteSqlCommand` alone.** In `AloraWebApp.DataLayer` (excl. bin/obj):

| Pattern | ~Matches |
|---------|----------|
| `Utils.CommandSolver(_cmd, "[dbo].[…]")` | 325 |
| Literal `[dbo].[Name]` anywhere | 382 matches / **371 unique names** |
| `ExecuteSqlCommand` | 21 |
| `SqlQuery` | 12 |
| `CommandType.StoredProcedure` | 5 |
| `new SqlCommand` | 9 |
| WebUI `[dbo].[…]` | ~19 |
| PP.DataLayer `[dbo].[…]` | ~1 |

`CommandSolver` (`AloraWebApp.Core\Utils\Utils.cs`) sets `CommandType = StoredProcedure` by default and assigns `CommandText` — so the **second argument string literal** is the real call site. Example: `CommandSolver(_cmd, "[dbo].[PRC_GET_OASIS]")`. Also: `ExecuteSqlCommand` with `const string query = "[dbo].[Payer_Delete] @…"` (params after name). `UndeleteDocumentsRepository` returns `[dbo].[…]` from a switch (still literal names in source).

Coverage vs 454 procs: ~371 unique `[dbo].[Name]` in DataLayer alone → much closer than the earlier “23 files” misread. Remaining gap = other projects, jobs/SSRS, or unused procs — not “unknown call style”.

Not every `ExecuteSqlCommand` names an object: `DatabaseContextExtensions` runs file contents / interpolated DDL (`IDENTITY_INSERT`).

**Implications for `calls-sql` (`sql-candidates.ts`):**

- Free-form underscore regex over whole method bodies is the wrong extractor: false positives (`FK_AR_Payer`, `IDENTITY_INSERT`) and wrong confidence (`Payer_Delete`, `RPT_*` as weak).
- Prefer **call-site grammar**: string literals that are (a) `[dbo].[X]` / `[X]`, or (b) args to `CommandSolver` / `ExecuteSqlCommand` / `SqlQuery`.
- Existence check against a `db` index improves **audit/orphan** reports; it is **not** required to fix precision of C#→name edges, and must **not** merge repo indexes.

### Design sketch — C#↔SQL without mixing indexes (grill, not ADR)

**Hard split**

| Side | Owns | Does not own |
|------|------|----------------|
| `code` (alora-plus index) | “Method M claims SQL object name X” via dangling edge `calls-sql*` (`target_id=NULL`, `target_name=X`) | Path/id into `aloradatabase` SQLite |
| `db` (aloradatabase index) | Artifact for object X (kind, columns/params, capped body, DDL FKs) | Edges back to C# methods |
| Agent / optional reconcile | Join on **bare object name** only (strip `[dbo].[]`) | Silent multi-repo fan-out |

Same pattern as EF `maps-to-table` leaning: claim in one index, resolve at query time.

**Precision without existence (fix enricher first)**

1. Drop (or demote to ultra-weak) whole-body `Foo_Bar` scan.
2. Extract only from high-signal literals: `\[(?:dbo)\.\]?\[([A-Za-z_][A-Za-z0-9_]*)\]` and/or tree-sitter string args of known callees.
3. Normalize to bare name `Payer_Delete` as `target_name`.
4. Confidence: bracket+known-callee → strong; bare underscore leftover → weak or discard.

**Existence / orphans (separate product surface)**

- Do **not** open `aloradatabase` SQLite while indexing `alora-plus`.
- Optional later: explicit multi-repo reconcile CLI/MCP (or `search_global`) that reads both indexes read-only and reports: called-but-missing, present-but-uncalled. Never writes cross-repo `target_id`.

**Two jobs, do not conflate**

1. “Which proc does this repository method call?” → code-first dangling edge → vertical `db` search by exact name.
2. “Which of 454 procs have no C# caller?” → reconcile only; needs both indexes; not a reason to merge graphs.

---

## Session decision (2026-07-25)

- **Pending ADR for `db` specialist:** **not yet.** Keep this note as grill only; do not open `docs/adr/` until user says go.
- **`.sqlproj` / project surface (locked):** index **all schema database objects that belong to the SSDT projects** in the solution — all **five** `.sqlproj`s (repo uses `.sqlproj`, not `.dbproj`). Not main-only.
- **Stored procedures (locked):** include all stored procedures, including `RPT_*`; they are execution targets from `alora-plus` data-access classes.
- **Deploy scripts (locked):** always exclude Seeds and Post_Deploy. Also exclude Snapshots and bin-obj noise.

## Leanings from grill (not final ADR)

### Scope

- **Projects:** all five `.sqlproj`s (locked 2026-07-25).
- **Kinds:** Tables / Procs / Views / Functions / Types under those projects.
- **Stored procedures:** include all, including `RPT_*`.
- **Exclude:** Seeds / Post_Deploy / Snapshots / bin-obj.
- **dacpac:** later as **name catalog validator** only; prefer SSDT `.sql` as SoT.

### Table relationship graph (leaning)

- **Declarative FKs only** from table DDL → edges `fk` / `references-table`.
- Do **not** infer JOINs from procs for v1 (noisy).
- Do **not** invent soft links from column-name heuristics in core (optional Alora enricher later).

### Wide tables (leaning — option “a”)

- One artifact per table.
- Store **column name + type list** (metadata / capped body for FTS).
- Do **not** dump full 500-line CREATE into search hits.
- **No embeddings** of fat table bodies in v1.
- Satellites without FK (`*_Sig`): separate artifacts; no invented parent edge in v1.

### Options sketch (for future ADR — not chosen)

1. **Stay on `text`** — ignore/limits only; cheapest; weak structure.
2. **New `db` specialist** — parse `.sql` → `ArtifactRecord` / `EdgeRecord` into same schema.
3. **Hybrid** — lightweight structural artifacts + optional Alora naming enricher; defer/cap embeddings.

**Token-first / KISS bias:** hybrid or thin `db` over full AST / skills-graph sqlparser copy-paste.

---

## Still open (SQL / schema forks)

- Top retrieval job ranking (exact name vs columns vs SQL refs vs C#→SQL vs business phrase).
- `text` enough vs `db` vs hybrid.
- Embeddings budget for ~1k SQL bodies.
- Alora naming in core vs profile/enricher only.

---

## Suggested next steps (when user resumes)

1. Rank retrieval jobs, especially stored-procedure name/reference lookup from `alora-plus`.
2. Optional Phase B forensics (OasisE / PatAdm / signature / fat Hospice note).
3. Pick option 1/2/3; then open a **pending ADR** under `docs/adr/` only when user says go.

---

## SQL-specific anti-patterns (do not copy)

- Full SQL AST / overbuilt edge taxonomy.
- Embedding every script by default.
- Inferring JOINs from procs or soft column-name links in core for v1.
