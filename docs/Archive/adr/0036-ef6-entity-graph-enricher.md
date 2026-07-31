# ADR-0036 — EF6 entity graph enricher (Code First annotations + conventions)

**Status:** Implemented  
**Date:** 2026-07-31  
**Architect: NOW (follow-on to ADR-0035)** — improves **code-graph neighbors** for Alora domain entities using EF6 DataAnnotations + Code First naming conventions. Depends on or ships after `db` table artifacts for `maps-to-table` resolution; entity↔entity edges are valuable even before `db` exists.

## Objective

Add an **Alora (or generic C#) enricher pass** that turns EF entity classes into graph edges:

- `maps-to-table` — class → SQL table name (`[Table("X")]` or class name convention under `Entities/`).
- `references-entity` — nav property / `[ForeignKey]` / virtual entity nav → related entity.
- Optional `exposed-by-context` — `DbSet<T>` on `*Context` → entity.

Join to ADR-0035 when `db` table artifacts exist (`maps-to-table` target resolves to `source=db` only — never the entity class itself).

## Context

- Alora Domain/Entities: ~568 files; heavy `[Table]` / `[Key]` / `[ForeignKey]` / nav `virtual` usage; Fluent relationships rare (mostly `HasPrecision`).
- EF6 priority: Fluent > annotations > [conventions](https://learn.microsoft.com/ef/ef6/modeling/code-first/conventions/built-in) / [data annotations](https://learn.microsoft.com/ef/ef6/modeling/code-first/data-annotations).
- Today StarGate only records heritage (`extends`/`implements`) and indexes properties; no EF-aware edges.
- Example: `AideConnect` → `Visit`/`Caregiver` via nav+FK scalars; `[ForeignKey("HHANoteByVisitNum")]` when names diverge (`CGNum`, `AdmNum`).

## Decision

| Decision | Choice |
|----------|--------|
| Placement | Enricher under profile `alora` (reuse MVC5 attribute patterns) |
| Not a specialist | Remains `source: 'code'` |
| v1 signals | `[Table]`, `[ForeignKey]`, `[NotMapped]` skip, virtual entity navs, `DbSet<T>` |
| Convention pairing | Virtual entity-typed nav → `references-entity` (single relation name; no strong/weak split in v1) |
| Column/StringLength/Required | Ignore for graph (noise) |
| Fluent `OnModelCreating` relationships | **DEFER** (Alora barely uses them for FKs) |
| `maps-to-table` target resolve | Prefer `source=db` `type=table`; leave dangling for cross-repo companion join; **never** attach to same-named code class |
| Entity gate | `[Table]` **or** path under `Entities/` (skip `BaseEntity` / `BaseEntityNewSchema` marker classes) |
| Plural mismatch (`Wound`/`Wounds`) | Rely on `[Table]` when present; else class name (document dangling) |

## Non-goals

- Replacing `db` DDL FK graph (0035 owns schema truth from SQL).
- Full EF model builder simulation.
- InverseProperty / complex types / TPH strategies (unless proven necessary).

## Phases

- [x] **Phase 1 — Table + ForeignKey attributes** — Emit `maps-to-table` and explicit `references-entity` from `[ForeignKey]` + nav type. Verify: `AideConnect` → table `AideConnect`; `HhaNoteByVisit` edge present. **Verified 2026-07-31** unit `enrichers.test.ts`.
- [x] **Phase 2 — Convention nav pairing** — Virtual entity-typed navs → `references-entity` (Visit/Caregiver/PatAdm). Verify: goldens in unit test; `[NotMapped]` skipped.
- [x] **Phase 3 — Join to db artifacts** — `maps-to-table` resolves `target_id` to db table same-unit; cross-repo via companion name-join (`xref:…`) like `calls-sql*`. Verify: neighbors entity→table fixture.
- [x] **Phase 4 — DbSet exposure** — `*Context` `DbSet<T>` → `exposed-by-context`. Verify: `AloraModelContext`→`AideConnect` / `Visit` in unit test.

## Exit criteria

1. Enricher registered for `alora` profile; unit tests for attribute + convention + DbSet + cross-repo maps-to-table.
2. `stargate_neighbors` on a seed entity shows related entities (not only `BaseEntity*`).
3. Documented boundary vs ADR-0035 (code call/entity graph vs SQL schema graph).
4. No MCP surface change (0035 owns `db` enum).

## Pending decisions and gaps

### Core pending

- [x] Ship Phase 1 in parallel with 0035 — **done this session after 0035 P1–4.**
- [x] Confidence split: single `references-entity` for attribute + convention (KISS).

### Open questions

1. Should `BaseEntity` / `BaseEntityNewSchema` marker gate “is entity” or is `[Table]` / folder `Entities/` enough? — **resolved:** folder/`[Table]`; skip marker base class names.
2. Plural table mismatch (`Wound` vs `Wounds`) — rely on `[Table]` only when present; else class name may dangle.

### Nice-to-have

- InverseProperty; Fluent relationship scrape.

## Next-session prompt

1. **Starting state** — ADR-0036 Phases **1–4 done** (uncommitted with 0035).
2. **Session objective** — Dogfood neighbors on live AideConnect; archive 0035+0036 together if exit criteria met.
3. **Core pending** / **Open questions** / **Nice-to-have** — Fluent DEFER; plural mismatches.
4. **Exit criteria** — Archive with 0035; tests green; no commit unless asked.
