# ADR-0056 — Alora Crystal report invocation graph (StarGate) + inspect MCP (CrExtractor)

> **PERMANENTLY REJECTED (2026-12-09):** `CrExtractorMCP` (`crystal-inspect`) has been **permanently eliminated** from the Alora suite (`alora-method` `ADR-188`, `alora-method-tutorials` `STU-032`). Do NOT execute this ADR, do NOT implement a Crystal report enricher or `crystal_inspect_report` integration, and do NOT install or reference `CrExtractorMCP` in any StarGate workflow or playbook.

**Status:** Rejected (CrExtractorMCP permanently eliminated — 2026-12-09)
**Date:** 2026-10-03
**Architect: REJECTED permanently (2026-12-09) — CrExtractorMCP (`crystal-inspect`) is permanently eliminated from the Alora suite (`alora-method` ADR-188, `STU-032`). Kept strictly as historical context; do not execute any phase.**
**Related:** [ADR-0054](../../adr/0054-operator-mcp-contract.md) (six operator tools, no 7th), [ADR-0035](./0035-database-specialist-ssdt-lexical-graph.md) (`db-catalog.json` ingest pattern), [ADR-0026](./0026-alora-plus-lexical-graph-relations.md) (neighbors on `artifacts`/`edges`), `alora-method` ADR-188 (permanent elimination of `crystal-inspect`), `alora-method-tutorials` STU-032.

## Objective

Give agents a **who-loads-this-.rpt** graph inside StarGate (ReportController action → `.rpt` → service/SP) using the **existing** per-repo `index.sqlite` `artifacts`/`edges` tables, and a **on-demand Crystal ficha** (`crystal_inspect_report`) owned exclusively by **CrExtractorMCP** (`C:\Repo\CrExtractorMCP`). Team-shared fichas are a **committed JSON catalog** (same spirit as `db-catalog.json`), not machine-local cache and not sqlite in git.

## Context

### Evidence

- **Alora load sites are not 1:1.** `ReportController.LoadReport` (`AloraWebApp.WebUI/Controllers/ReportController.cs`) defaults the `.rpt` name to the MVC **action** (`~/Reports/{action}.rpt`) when `reportName` is empty; callers also pass an explicit name (`LoadReport("rptHHANoteByVisit")`) and some actions call `Server.MapPath("~/Reports/….rpt")` without the helper. Counted in-tree: **97** `public ActionResult rpt*` methods; **269** `.rpt` files under `AloraWebApp.WebUI/Reports`. Multiple `LoadReport` patterns → the graph is many-to-many, not action≡file.
- **StarGate specialist contract is three ids.** `SpecialistId = 'code' | 'text' | 'db'` (`src/domain/types.ts`). ADR-0054 locks **six** operator MCP tools. There is no 7th tool and no fourth specialist.
- **Storage already exists.** Per-repo `.StarGate-SDD/index.sqlite` (`INDEX_DIR` / `INDEX_DB` in `src/domain/config.ts`; schema `src/infrastructure/sqlite/schema.sql`: `artifacts`, `edges`). Offline FK ingest already reads `<repo>/.StarGate-SDD/db-catalog.json` (`src/specialists/db/db-catalog-ingest.ts`). Alora code enricher already emits typed relations (`src/specialists/code/enrichers/alora/relations.ts`).
- **Crystal inspect MCP MVP exists** (sibling repo, testable without this enricher): `CrExtractor.Mcp.exe --inspect --path <file.rpt>` → markdown (tables, parameters, formulas, groups, subreports, synthetic XSD). Host never references Crystal; net48 x64 worker `ReportDocument.Load` only. Cache-first `InspectDocument` JSON. No Fill, no SQL. Architecture: `C:\Repo\CrExtractorMCP\docs\architecture.md`.

### Assumptions

- Agents already have `stargate_search` / `stargate_neighbors` for code/SQL. They call **CrExtractorMCP** only when the Crystal column/parameter map is needed.
- Committed catalog may hold **static metadata + rpt hashes + paths**, never PHI row values.
- Hash correlation (sha256 of `.rpt` bytes) is how a catalog row, a file on disk, and an inspect cache key meet — not a second database.

### Decision drivers

- Putting Crystal `Load()` inside StarGate would duplicate CrExtractorMCP, pull GAC/net48 into the Node indexer, and violate “StarGate does not Load Crystal”.
- A `report` specialist or 7th MCP tool would split retrieval and break ADR-0054.
- Neo4j or `.StarGateSDD.Reports` sqlite would fork graph SoT away from `index.sqlite`.

## Decision

1. **Invocation graph SoT is StarGate-SDD**, not CrExtractorMCP. Edges describe *who loads which report file* (and onward to services/SPs already in the code/db graph). CrExtractorMCP does not parse `ReportController`.
2. **Do not** add `SpecialistId` `'report'`. Keep `code | text | db`. Crystal files are not a fourth vertical.
3. **Do not** add a 7th operator MCP tool (ADR-0054). `crystal_inspect_report` stays on the **CrExtractorMCP** server (unique MCP SoT: `C:\Repo\CrExtractorMCP`). StarGate’s six tools stay search/grep/neighbors/index/discover/status.
4. **Implementation path (future; not executed by writing this ADR):**
   - Alora **`code` enricher** emits a new relation, e.g. **`loads-report`**, from controller/action (or helper) → `.rpt` artifact name/path; **and/or**
   - Ingest committed **`report-catalog.json`** (or a small directory `alora-plus/.StarGate-SDD/report-catalog/`) the same way `db-catalog.json` fills `artifacts`/`edges`.
5. **Storage:** existing per-repo **`index.sqlite`** `artifacts` and `edges` only. **No Neo4j. No second sqlite** (not `.StarGateSDD.Reports`, not a reports sidecar DB).
6. **Crystal ficha** (fields, parameters, synthetic XSD) is **CrExtractorMCP** `crystal_inspect_report`, **on-demand**, **cache-first** (`InspectDocument` JSON; markdown formatted at read). StarGate **does not** `ReportDocument.Load`.
7. **Team share of fichas:** committed JSON catalog under the Alora unit, e.g. `alora-plus/.StarGate-SDD/report-catalog/` (same family as `db-catalog.json`). **Not** `%LOCALAPPDATA%\CrExtractorMCP\inspect-cache\`. **Not** `index.sqlite` in git.
8. **Agent orchestration:** `stargate_search` / `stargate_neighbors` to answer who-loads-this-rpt; then `crystal_inspect_report` only if a column/parameter map is needed.
9. **Safety:** no Fill, no live SQL, no PHI rows in catalog or inspect payload. Inspect is static metadata only.
10. **MCP MVP** in CrExtractorMCP is the independent test path for inspect; this ADR does not block that CLI.

### Suggested edge / catalog shape (lock in Phase 1 tests)

`loads-report` (code artifact → report file name/path), plus optional catalog nodes for `.rpt` files (`type` e.g. `crystal-report`, `source: 'code'` — **not** a new specialist). Catalog JSON may include `rptPath`, `sha256`, `invocationRefs` (action names), never connection passwords or row samples.

Hash correlation (later phase): `sha256(.rpt bytes)` aligns catalog row ↔ disk file ↔ CrExtractor inspect cache key (`sha256 + invocation_ref + extractorVersion`).

## Non-goals

- Implementing the Alora enricher or catalog ingest **in this ADR’s first session** (proposed only)
- Fourth specialist `report`; 7th StarGate MCP tool; listing `stargate_answer`
- Neo4j; second sqlite; committing `index.sqlite`; committing inspect-cache
- StarGate calling Crystal `Load()` / Fill / SQL / PHI
- Copying CrystalReportExtractor WinForms/RDL into StarGate or CrExtractorMCP
- Installing CrExtractorMCP into the operator’s global Cursor/Claude `mcp.json` (Claude Code plugin dir only)
- Making CrExtractorMCP the SoT for StarGate ADRs (pointer only: `CrExtractorMCP/docs/stargate-integration.md`)

## Phases

Permanently rejected on 2026-12-09 and archived on 2026-12-13 without execution. Checkboxes are removed because nothing here is pending.

- Phase 1 — Enricher design lock: `loads-report` grammar + unit fixtures (default `LoadReport()`, `LoadReport("other")`, `MapPath` without helper; assert graph is not 1:1). No Crystal Load.
- Phase 2 — Alora `code` enricher pass (or equivalent) writes `loads-report` into existing `edges` / `.rpt` artifacts in `index.sqlite`. Verify: `stargate_neighbors` from a `rpt*` action hits the report file name.
- Phase 3 — Catalog ingest: read committed `alora-plus/.StarGate-SDD/report-catalog/` (or `report-catalog.json`) like `db-catalog.json`; merge into same `artifacts`/`edges`; no live SQL.
- Phase 4 — Hash correlation: catalog `sha256` ↔ `.rpt` bytes ↔ inspect cache key; document agent playbook (search/neighbors then `crystal_inspect_report`). Still no 7th tool.

## Exit criteria

Permanently rejected — not applicable.

- `SpecialistId` remains `code | text | db`; operator MCP still exactly six names
- Who-loads-this-rpt is answerable via `stargate_search` / `stargate_neighbors` on `index.sqlite` (no Neo4j, no reports sidecar DB)
- Crystal ficha still comes only from CrExtractorMCP `crystal_inspect_report` (or its `--inspect` CLI)
- Team catalog is committed JSON under `.StarGate-SDD/report-catalog/`; inspect-cache stays machine-local
- No Fill, no live SQL, no PHI rows in catalog
- Focused enricher/ingest tests green when phases execute; this file stays Pending until then

## Pending decisions and gaps

### Core pending

Exact catalog file layout (`report-catalog.json` vs directory of per-rpt JSON) — lock in Phase 3 with a fixture, mirroring `tools/db-catalog/`.

Whether `.rpt` artifacts use `source: 'code'` (recommended) vs a metadata flag only — must **not** introduce `source: 'report'`.

### Open questions

- Rank/boost for `loads-report` vs existing `calls-sql*` (ADR-0052) — default: same as other explicit Alora edges unless measured otherwise.
- Subreports inside a `.rpt` are Crystal inspect payload, not extra StarGate specialists.

### Nice-to-have

- Generator that walks `ReportController` once and writes catalog JSON (offline, like db-catalog export). Not required to close Phase 1.
- CrExtractor inspect markdown committed as samples — **reject** if huge/PHI-adjacent; gitignore `samples/inspect-out/`.

## Next-session prompt

1. **Starting state** — File written at `docs/adr/0056-alora-crystal-report-graph.md`. Status Pending. Phases 1–4 `[ ]`. Index row in `docs/adr/README.md`. **No enricher code yet.** CrExtractorMCP inspect MVP already runnable (`scripts/publish.ps1` + `scripts/inspect-rpt.ps1`) without this ADR.
2. **Session objective** — After the user asks: EXECUTE Phase 1 only (lock `loads-report` grammar + fixtures). Do not Load Crystal in StarGate. Do not add a 7th tool or `report` specialist.
3. **Core pending** / **Open questions** / **Nice-to-have** — catalog file vs directory (Phase 3); `source` stays `code`; ranking follow-on.
4. **Exit criteria** — Phases as above; six MCP tools; `index.sqlite` only; inspect remains CrExtractorMCP.
