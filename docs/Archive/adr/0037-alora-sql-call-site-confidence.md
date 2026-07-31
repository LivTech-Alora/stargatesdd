# ADR-0037 — Alora SQL call-site confidence: API-first + RPT_ (cautious SP_)

**Status:** Implemented  
**Date:** 2026-07-31  
**Architect: NOW** — improves graph edge quality for lexical/neighbors product cut (`calls-sql*` → db artifacts). No new MCP tools; no messIA/answer/embeddings reopen.

## Objective

Tighten Alora SQL-pass confidence so known execute APIs promote SQL-looking literals to `calls-sql-strong`, and expand the strong-by-prefix / weak-body allowlist with `RPT_` while keeping `SP_` out of weak-body noise.

## Context

- Canonical miss: `ReportRepository.RptPrUtilization` → `CommandSolver(_cmd, "[dbo].[RPT_PRIOR_AUTHORIZATION_UTILIZATION]")` was only `calls-sql` (or missed on weak body) because strong prefixes were `PRC_` / `FN_` only.
- `SP_` alone is ambiguous vs SQL Server system `sp_*`; do not promote by prefix.
- Enricher must remain single-repo / dangling-by-name; companions + neighbors resolve.

## Decision

| # | Decision | Choice |
|---|----------|--------|
| 1 | **API-first strong** | Known execute API (`CommandSolver`, `Execute*`, `SqlCommand`, … — existing set) + SQL-looking string literal → **`calls-sql-strong`**, regardless of `PRC_` / `FN_` / `RPT_` / bare underscore names (e.g. `Payer_Delete`, `SP_*` at that site). |
| 2 | **Prefix allowlist** | Add **`RPT_`** to strong-by-prefix and to the **weak body** allowlist (with `PRC_` / `FN_`). |
| 3 | **`SP_` policy** | **Not** strong-by-prefix. AST execute-API path still gets strong via (1). **Weak body: skip `SP_` in v1** (DEFER weak-body `SP_`). |
| 4 | **Unchanged** | No second DB open; strip `//` / `/* */` on weak path; reject `FK_` / `PK_` / …; no evidence JSON / `search_global` / multi-repo reconcile in enricher. |
| 5 | **Docs** | Update `docs/guides/code-enrichers.md` Alora SQL pass section. |

## Non-goals

- Weak-body `SP_` acceptance (DEFER).
- Edge evidence JSON, `search_global`, opening `aloradatabase` from the enricher.
- New MCP tools or Codegraph aliases.
- Full alora-plus reindex as close blocker (optional dogfood / fixture OK).

## Phases

- [x] **Phase 1 — Implement + unit tests** — API-first strong in `sql-candidates.ts`; `RPT_` strong/weak allowlist; skip weak-body `SP_`. Verify: CommandSolver+`[dbo].[RPT_…]` → `calls-sql-strong`; CommandSolver+`PRC_` still strong; weak `RPT_` accepted; weak `SP_` rejected; constraint prefixes rejected. **Verified 2026-07-31** — focused enricher/SQL tests + `npm test` 310/310.
- [x] **Phase 2 — Docs + CONTINUITY + closeout** — Update `code-enrichers.md`; mark phases; archive ADR; refresh `docs/adr/README.md` + `docs/CONTINUITY.md`. Optional neighbors dogfood if indexes warm.

## Exit criteria

1. Unit tests cover the six cases in Phase 1.
2. Guide + CONTINUITY match SoT; ADR Implemented/Archived.
3. No MCP surface change; `npm test` green.
4. No commit unless user asks.

## Pending decisions and gaps

### Core pending

- [x] Ship Phase 1 confidence rules + tests.
- [x] Ship Phase 2 docs/closeout.

### Open questions

- None for v1.

### Nice-to-have

- Weak-body `SP_` after measured false-positive rate (DEFER).
- Live dogfood: `RptPrUtilization` → `RPT_PRIOR_AUTHORIZATION_UTILIZATION` neighbors/xref (needs alora-plus reindex with new enricher; fixture covers logic).

## Next-session prompt

1. **Starting state** — ADR-0037 **Implemented/Archived**; `npm test` 310/310; guide SQL pass updated.
2. **Session objective** — User-authorized commit of 0035–0037 + docs; optional alora-plus incremental reindex to promote live `RPT_*` edges; dogfood neighbors `RptPrUtilization` → `RPT_PRIOR_AUTHORIZATION_UTILIZATION`.
3. **Core pending** / **Open questions** / **Nice-to-have** — Weak-body `SP_` DEFER; multi-SSDT / catalog drift backlog.
4. **Exit criteria** — Commit when asked; MCP reload if needed; optional plus reindex smoke.
