# Dogfood — ALORAMVC-37165 Medical Record Lite

**Date:** 2026-08-02  
**Ticket:** ALORAMVC-37165 (Medical Record Lite)  
**Workspace:** ticket folder + sticky `STARGATE_EXTRA_ROOTS` / `STARGATE_CODE_PROFILE=alora`  
**ADR:** none (measured dogfood only; no new product ADR)

Lexical + graph only (`stargate_*`). No Ollama / messIA / `stargate_answer`.

## Result: **2/2 slices PASS — dogfood closed**

Product cut worked for a real epic flow (C# → SQL) and for session/JS/ViewModel navigation.

| Slice | Focus | Verdict |
|-------|--------|---------|
| 1 | Epic flow: AllDocuments → SummaryRepository → `PRC_GET_ALLDOCSSUMMARY` | **PASS** |
| 2 | Session + JS + VM: PatientChart Index deps, certPeriod JS chain, AllDocumentsViewModel | **PASS** |

## Slice 1 — epic flow

- `stargate_discover` OK.
- Full chain: `AllDocumentsController.GetByAdmission` → `AllDocumentsService` → `SummaryRepository.GetAllDocuments` → `PRC_GET_ALLDOCSSUMMARY` (`calls-sql-strong` cross-repo).
- Neighbors good on C#.
- SP→table neighbors empty (known; not blocking).
- Short repo name → `repo_unknown` (by design).
- Grep multi-word noise (ergonomic only).

## Slice 2 — session + JS + VM

- `PatientChartController.Index` deps: `IPatAdmService`, `IPatientChartUtils`, `ICertificationPeriodsService`; `GetPatInsByPatientAdmission` needed one search follow-up.
- JS: `certPeriodCallback` → `printTable` → `printAllDocumentsTable` → `AllDocuments.GetByAdmission` via `calls-action`.
- `AllDocumentsViewModel` single producer.

## Known gaps (non-blocking)

| Gap | Notes | Action |
|-----|--------|--------|
| SP→table neighbors empty | Known graph limit | No ADR |
| Short repo name → `repo_unknown` | By design | Pass absolute / discover unit id |
| Grep multi-word noise | Ergonomic | Prefer precise tokens / search |
| One search follow-up (`GetPatInsByPatientAdmission`) | Operator iteration | Acceptable |

## Tips

- Neighbors C#→VB: edge lives on the **C# caller**; VB leaf `out` may be empty — use caller `out|both` or VB `in|both`.
- Prefer absolute repo paths (or discover unit ids); short names hit `repo_unknown`.

## Next

- Implement Medical Record Lite in **alora-plus**.
- StarGate idle unless a new measured lexical/graph pain appears (then gap note + user OK before any ADR).
