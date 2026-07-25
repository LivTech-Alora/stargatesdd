# Archived — Alora DB specialist grill (monolith)

> **Superseded (2026-07-24).** Split into live pending ideas:
> - [Alora database schema index](../pendig-ideas/alora-database-schema-index-2026-07-24.md)
> - [Other pendings (StarGate / EF / watcher / search_global)](../pendig-ideas/alora-db-specialist-other-pendings-2026-07-24.md)
>
> Historical only — **not** SoT. See [ADR-0012](./adr/0012-alora-db-grill-doc-split.md) (archived with this split).

**Original status:** grill / research only — **not** an ADR, **not** scheduled implementation.  
**Date:** 2026-07-24  
**Repos:** StarGate-SDD + aloradatabase (+ alora-plus Entities for cross-link design)  
**Constraint reminder:** SoT is `src/`; no skills-graph runtime import; do not treat Archive or `alora-central-documentation` as SoT.

---

## Why this note exists

Capture skeptical design notes from a grill-me session so a later session can open a pending ADR (or decide “not worth a `db` specialist yet”) without re-deriving context.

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

---

## StarGate today (relevant facts)

- Specialists: `code` \| `text` only. Backlog already mentions DB specialist.
- `text`: whole-file → `text_fts`; **no** artifacts/edges; **semantic: false**.
- Code Alora enricher: `calls-sql` / `calls-sql-strong` from name heuristics; comment says a later **db-index existence check** is the real filter.
- One SQLite per repo: `<repo>/.StarGate-SDD/index.sqlite`.
- Vertical search: `specialist` + `repo` when multi-root; no silent fan-out.
- Seven MCP tools; expand specialist enum without new tools unless ADR says otherwise.
- ADR-0011: languages + enrichers + profiles (`STARGATE_CODE_PROFILE=alora`).

### How paths are stored

- **Relative to repo root**, POSIX `/` via `toPosix`.
- Tables: `artifacts.path`, `text_files` / `text_fts.path`, `file_state.path`.
- Search hits also carry absolute-ish `repoPath` (resolved root + posix); open file = join(repoPath, path).
- Example: `Alora Databases/dbo/Tables/HospiceSkilledNote.sql` — not a Windows absolute path.

### How change detection works

- **No File System Watcher** in StarGate (`chokidar` / `fs.watch` absent under `src/`).
- Update trigger: **explicit** only — MCP `stargate_index` or CLI `index`.
- Incremental: walk → FNV-ish `hashContent` → compare `file_state.content_hash` → re-collect dirty paths only; ADR-0008 removes deleted paths.
- Cost: every index **reads/hashes** walked files; only **parses** dirty ones.

### skills-graph contrast (code only; docs omitted in research)

- **Has** opt-in code watcher: `lib/watch.js` + **chokidar**; MCP starts if `config.code.enabled && config.code.watch` (default **`watch: false`**).
- Per-file reconcile + debounced embedding/centroid refresh.
- Also: `fs.watch` for Ollama config hot-reload; VS Code extension watches settings/live.json (UI, not graph reindex).
- Do **not** copy watcher into StarGate `db` v1 by default — separate product decision.

---

## Leanings from grill (not final ADR)

### Scope (leaning)

- **v1 index surface:** prefer **`Alora Databases\dbo\` only** (Tables / Procs / Views / Functions / Types).
- **Exclude** Seeds / Post_Deploy / Snapshots / bin-obj from schema SoT indexing (noise).
- **dacpac:** useful maybe later as **name catalog validator**, not primary SoT (stale Snapshots, no good edit path, multi-project). Prefer SSDT `.sql`.

### Table relationship graph (leaning)

- **Declarative FKs only** from `dbo\Tables\*.sql` → edges `fk` / `references-table`.
- Do **not** infer JOINs from procs for v1 (noisy).
- Do **not** invent soft links from column-name heuristics in core (optional Alora enricher later).

### Wide tables (leaning — option “a”)

- One artifact per table.
- Store **column name + type list** (metadata / capped body for FTS).
- Do **not** dump full 500-line CREATE into search hits.
- **No embeddings** of fat table bodies in v1.
- Satellites without FK (`*_Sig`): separate artifacts; no invented parent edge in v1.

### EF entities ↔ SQL (leaning — option “a”)

- **Do not merge** `alora-plus` and `aloradatabase` indexes.
- Join key: `[Table("X")]` on entity ↔ SQL table artifact name / `dbo\Tables\…`.
- **Never** join on C# class name alone (`OasisE` → table `OASISE`; `Wound` → `Wounds`).
- v1 agent flow: vertical search in each repo; optional later `maps-to-table` edge in **code** index (`target_id=NULL`) same pattern as `calls-sql`.
- EF navigations = domain tree; DDL FKs = physical constraints — both useful, different jobs.
- Unified cross-repo graph pushes **`search_global`** (explicit multi-repo) before over-investing in `db`.

### Options sketch (for future ADR — not chosen)

1. **Stay on `text`** — ignore/limits only; cheapest; weak structure.
2. **New `db` specialist** — parse `.sql` → `ArtifactRecord` / `EdgeRecord` into same schema.
3. **Hybrid** — lightweight structural artifacts + optional Alora naming enricher; defer/cap embeddings.

**Token-first / KISS bias:** hybrid or thin `db` over full AST / skills-graph sqlparser copy-paste.

---

## Still open (critical forks)

- Confirm Q1 scope: `1a` dbo-only vs Seeds/post-deploy.
- Which `.sqlproj`s in v1 (main only vs all five).
- `RPT_*` include/exclude.
- Top retrieval job ranking (exact name vs columns vs SQL refs vs C#→SQL vs business phrase).
- `text` enough vs `db` vs hybrid.
- Cross-repo: two searches vs dangling edges vs wait for `search_global`.
- Embeddings budget for ~1k SQL bodies.
- Alora naming in core vs profile/enricher only.
- Whether watcher (chokidar-style) is ever wanted in StarGate (orthogonal to `db`).

---

## Suggested next session

1. Finish grill forks (or user says “skip grill”).
2. Phase B forensics sample set (OasisE / PatAdm / signature / one fat Hospice note + children).
3. Pick option 1/2/3 + exit criteria (fixture SQL under StarGate tests, no Archive).
4. If proceeding: short **pending ADR** under `docs/adr/` — English-only; no implementation until explicit go.

---

## Do not copy from skills-graph (personal/product caution)

- Full SQL AST / overbuilt edge taxonomy.
- Silent multi-collection fan-out.
- Embedding every script by default.
- Opt-in watcher as a dependency of “having a db index.”
- Runtime npm import of skills-graph.
