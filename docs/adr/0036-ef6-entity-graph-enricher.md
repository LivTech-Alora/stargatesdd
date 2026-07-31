# ADR-0036 — EF6 entity graph enricher (Code First annotations + conventions)

**Status:** Pending  
**Date:** 2026-07-31  
**Architect: NOW (follow-on to ADR-0035)** — improves **code-graph neighbors** for Alora domain entities using EF6 DataAnnotations + Code First naming conventions. Depends on or ships after `db` table artifacts for `maps-to-table` resolution; entity↔entity edges are valuable even before `db` exists.

## Objective

Add an **Alora (or generic C#) enricher pass** that turns EF entity classes into graph edges:

- `maps-to-table` — class → SQL table name (`[Table("X")]` or class name convention).
- `references-entity` — nav property / `[ForeignKey]` / convention pairing → related entity.
- Optional `exposed-by-context` — `DbSet<T>` on `*Context` → entity.

Join to ADR-0035 when `db` table artifacts exist (`maps-to-table` target resolves).

## Context

- Alora Domain/Entities: ~568 files; heavy `[Table]` / `[Key]` / `[ForeignKey]` / nav `virtual` usage; Fluent relationships rare (mostly `HasPrecision`).
- EF6 priority: Fluent > annotations > [conventions](https://learn.microsoft.com/ef/ef6/modeling/code-first/conventions/built-in) / [data annotations](https://learn.microsoft.com/ef/ef6/modeling/code-first/data-annotations).
- Today StarGate only records heritage (`extends`/`implements`) and indexes properties; no EF-aware edges.
- Example: `AideConnect` → `Visit`/`Caregiver` via nav+FK scalars; `[ForeignKey("HHANoteByVisitNum")]` when names diverge (`CGNum`, `AdmNum`).

## Decision

| Decision | Choice |
|----------|--------|
| Placement | Enricher under profile `alora` (reuse MVC5 `collectAttributes` patterns) |
| Not a specialist | Remains `source: 'code'` |
| v1 signals | `[Table]`, `[ForeignKey]`, `[NotMapped]` skip, nav types to known entity classes, `DbSet<T>` optional |
| Convention pairing | Nav + adjacent `*Num`/`*Id` scalar → medium-confidence `references-entity` |
| Column/StringLength/Required | Ignore for graph (noise) |
| Fluent `OnModelCreating` relationships | **DEFER** (Alora barely uses them for FKs) |

## Non-goals

- Replacing `db` DDL FK graph (0035 owns schema truth from SQL).
- Full EF model builder simulation.
- InverseProperty / complex types / TPH strategies (unless proven necessary).

## Phases

- [ ] **Phase 1 — Table + ForeignKey attributes** — Emit `maps-to-table` and explicit `references-entity` from `[ForeignKey]` + nav type. Verify: `AideConnect` → table `AideConnect`; `HhaNoteByVisit` edge present.
- [ ] **Phase 2 — Convention nav pairing** — Infer edges for `Visit`+`VisitNum`, `Caregiver`+`CGNum`-style pairs without attribute. Verify: goldens for Visit/Caregiver/PatAdm; false-positive spot-check.
- [ ] **Phase 3 — Join to db artifacts** — After 0035 Phase 2, ensure `maps-to-table` / name match resolves `target_id` where table artifact exists. Verify: neighbors from entity to `db` table (or documented dangling if name mismatch e.g. `Wound`→`Wounds`).
- [ ] **Phase 4 — DbSet exposure (optional)** — `AloraModelContext` `DbSet<T>` → `exposed-by-context`. Verify: one context→entity neighbor sample.

## Exit criteria

1. Enricher registered for `alora` profile; unit tests for attribute + one convention case.
2. `stargate_neighbors` on a seed entity shows related entities (not only `BaseEntity*`).
3. Documented boundary vs ADR-0035 (code call/entity graph vs SQL schema graph).
4. No MCP surface change.

## Pending decisions and gaps

### Core pending

- [ ] Ship Phase 1 in parallel with 0035 Phase 1–2 vs strictly after tables exist.
- [ ] Confidence split: strong (attribute) vs weak (convention) relation names vs single `references-entity`.

### Open questions

1. Should `BaseEntity` / `BaseEntityNewSchema` marker gate “is entity” or is `[Table]` / folder `Entities/` enough?
2. Plural table mismatch (`Wound` vs `Wounds`) — rely on `[Table]` only?

### Nice-to-have

- InverseProperty; Fluent relationship scrape.

## Next-session prompt

1. **Starting state** — ADR-0036 Pending; blocked only on scheduling vs 0035.
2. **Session objective** — Prefer after 0035 Phase 2, or Phase 1 attributes-only anytime.
3. **Core pending** / **Open questions** / **Nice-to-have** — above.
4. **Exit criteria** — Phase 1 tests green; no MCP changes.
