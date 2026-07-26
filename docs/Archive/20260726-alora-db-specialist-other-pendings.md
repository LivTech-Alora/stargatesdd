# Archived idea — Alora DB grill: other pendings

**Status:** archived research — **not** an ADR, **not** scheduled implementation.
**Date:** 2026-07-24
**Archived:** 2026-07-26
**Repos:** StarGate-SDD + alora-plus Entities (cross-link design) + aloradatabase (join targets only)
**Constraint reminder:** SoT is `src/`; no skills-graph runtime import; do not treat Archive as SoT.

**Sibling:** [Alora database schema index](./20260726-alora-database-schema-index.md)
**ADR:** [ADR-0012](./adr/0012-alora-db-grill-doc-split.md) (doc split; not a `db` specialist ADR)

---

## Why this note exists

Non-schema pendings from the Alora DB grill: StarGate platform facts, watcher contrast, EF↔SQL join design, cross-repo / `search_global`, and product cautions. Kept separate from DB schema index leanings so platform workstreams stay readable.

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

---

## skills-graph contrast (code only; docs omitted in research)

- **Has** opt-in code watcher: `lib/watch.js` + **chokidar**; MCP starts if `config.code.enabled && config.code.watch` (default **`watch: false`**).
- Per-file reconcile + debounced embedding/centroid refresh.
- Also: `fs.watch` for Ollama config hot-reload; VS Code extension watches settings/live.json (UI, not graph reindex).
- Do **not** copy watcher into StarGate `db` v1 by default — separate product decision.

---

## EF entities ↔ SQL (leaning — option “a”)

- **Do not merge** `alora-plus` and `aloradatabase` indexes.
- Join key: `[Table("X")]` on entity ↔ SQL table artifact name / `dbo\Tables\…`.
- **Never** join on C# class name alone (`OasisE` → table `OASISE`; `Wound` → `Wounds`).
- v1 agent flow: vertical search in each repo; optional later `maps-to-table` edge in **code** index (`target_id=NULL`) same pattern as `calls-sql`.
- **Proc calls:** same dangling-edge rule — see sibling note “Design sketch — C#↔SQL without mixing indexes”. Do not resolve `target_id` across repos at index time.
- EF navigations = domain tree; DDL FKs = physical constraints — both useful, different jobs.
- Unified cross-repo graph pushes **`search_global`** (explicit multi-repo) before over-investing in `db`.

---

## Still open (platform / cross-repo forks)

- Cross-repo: two searches vs dangling edges vs wait for `search_global`.
- Whether watcher (chokidar-style) is ever wanted in StarGate (orthogonal to `db`).

---

## Product cautions (do not copy)

- Silent multi-collection / multi-repo fan-out.
- Opt-in watcher as a dependency of “having a db index.”
- Runtime npm import of skills-graph.
