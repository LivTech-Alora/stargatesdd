# ADR-0047 — Database specialist readiness for Alora daily

**Status:** Deferred (parked → improvements)
**Date:** 2026-08-09
**Architect: DEFER — valuable lexical/`db` ops quality, but not the single NOW track; menu ADR (0048) may offer Include db + index without waiting for catalog export/goldens.**

## Objective (parked)

Make the `db` specialist production-comfortable for daily Alora use against `aloradatabase` (SSDT + optional offline FK catalog + search / neighbors), with measurable exit criteria — without silently enabling `db` on all repos.

## Decision (portfolio)

1. **Demote** this workstream from Pending NOW. Full draft + phases live in [`docs/design/improvements-backlog.md`](../design/improvements-backlog.md) (**P1 — Database daily readiness**).
2. **ADR-0048** owns setup UX (“Include db?”, index-now with `specialistIds`). Catalog export, daily recipe polish, and goldens are **improvements**, not blockers for the menu.
3. Preserve REJECT: live SQL in indexer; dbo mounts under plus; silent global `db` default.

## Non-goals

- Competing with ADR-0048 as a second NOW ADR
- Implementing phases while Status is Deferred (unless user explicitly promotes)

## Phases (reference only — see improvements backlog)

Former phases (baseline → catalog export → daily recipe → goldens → conditional gap triage) are copied into the improvements backlog P1 section. Do not check them off here until this ADR is promoted back to Pending.

## Exit criteria (when promoted)

Same as improvements backlog P1: operator recipe + optional catalog path + goldens/opt-in tests; six MCP tools unchanged; no live SQL.

## Pending decisions and gaps

Owned by improvements backlog. Open questions (export language; hermetic vs live goldens; SSDT-only FK sufficiency; discover/doctor sqlproj hint) stay there as P1/P2.

## Next-session prompt

1. **Starting state** — ADR-0047 Deferred; **sole Pending NOW = ADR-0048** (Phase 0 locked; implement via adr-orchestrator).
2. **Session objective** — Do **not** execute 0047 unless user promotes it; prefer 0048 Phase 1+ CLI TTY setup. Catalog export / goldens stay improvements and **do not block** 0048.
3. **Core pending** — None on this ADR while Deferred.
4. **Exit criteria** — N/A until promoted.
