# ADR-0052 dogfood — ALORAMVC-35629 live indexes

**Date:** 2026-08-13  
**Worktree:** `C:\Repo\stargatesdd-improve-roslyn-analysis` (`improve-roslyn-analysis`)  
**Runner:** `tools/search-quality/adr-0052-dogfood.mts` (tsx; no reindex)

Indexes were present; none were rebuilt.

| Repo | Index | Identifier query |
|------|-------|------------------|
| alora-plus | present (~757 MB, 2026-08-07) | `ReportRepository`, `IReportRepository` |
| aloradatabase | present (~13 MB) | `RPT_VISIT_NOTE_STATUS` (db specialist) |
| alora-plus-ui | present (~30 MB) | `PatientChart` |

## alora-plus — `ReportRepository` (identifier; graph boost fired)

Class **#1** stays exact-name (id **7852**, score 56.7). Graph injected/re-ranked hop-1 hits:

| Rank | Id | Name | Type | matchedBy | graphBoost |
|-----:|----|------|------|-----------|------------|
| 1 | 7852 | ReportRepository | class | exact-name | — |
| 2 | 5469 | IReportRepository | interface | graph-neighbor | implements (out) |
| 3 | 53504 | PreBillingQAService | class | graph-neighbor | depends-on (in) |
| 4 | 63829 | ReportController | class | graph-neighbor | depends-on (in) |
| 5 | 64555 | SFaxController | class | graph-neighbor | depends-on (in) |
| 6 | 53674 | ReportService | class | lexical | depends-on (in) |

Methods on the same file remain below the type + DI callers. **Kill not triggered** (identifier head did not drop).

## alora-plus — `IReportRepository` (control)

Interface **#1** id **5469** exact-name 56.7. Same four DI callers occupy ranks 2–5 (`depends-on` in). Implementing class id **7852** is rank 6 (`implements` in).

## alora-plus — neighbors `ReportRepository` direction=in (Phase 1 regression)

Seed class id **7852**. **count = 4** (was 0 before hop-1 implements expansion): PreBillingQAService, ReportService, ReportController, SFaxController — all `depends-on`.

## alora-plus — prose (graph must not fire)

`leftover comment noise` and `controller bypass service save business data`: `identifierLike=false`, **graphBoostedHits=0**. Ranking is ordinary FTS / exact-name-token (pre-existing `Controller` property floor). Not a graph regression.

## Companions

- **aloradatabase:** `RPT_VISIT_NOTE_STATUS` procedure id **533** #1 (exact-name). Graph boost does not apply to `db`.
- **alora-plus-ui:** `PatientChart` function id **574** #1. `getPatientData` re-ranked via `calls` (already in the FTS set).

## Kill criteria (qualitative)

- Identifier MRR: class/interface remain rank 1 — **pass**
- Prose Precision@10: no graph boost — **pass**
- Do not proceed to Roslyn
