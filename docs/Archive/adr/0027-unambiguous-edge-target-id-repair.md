# ADR-0027 — Unambiguous edge `target_id` repair on index

**Status:** Implemented  
**Date:** 2026-07-30  
**Architect: NOW — improves code-graph neighbors (outbound ids) for the lexical+graph product cut; no LLM / messIA.**

## Objective

Ensure dangling edges with an **unambiguous** code target (`class` / `interface` / …) get a durable `target_id` on every index run, including stale indexes built before ADR-0026 resolve-at-write. Operators see outbound `stargate_neighbors` with `targetId` without a separate ad-hoc script.

## Context

- ADR-0026 added name resolution in `writeBatch` + inbound `target_name` fallback. Unit tests prove same-batch and later-batch backfill.
- Dogfood 2026-07-30 on live `alora-plus`: **0** edges with `target_id`, **128231** dangling, **~8535** uniquely resolvable. Example: `OAExportE` → `IOasisExporter` outbound has no id; inbound of `IOasisExporter` still works via name fallback.
- Incremental index with **no dirty files** skips `writeBatch`, so a pre-resolution DB never heals unless `--full` rewrites edges or an offline backfill runs.
- Offline script `tools/search-quality/runs/adr-0026-backfill-targets.cjs` already encodes the correct two-pass rules; promote that into the store + index path.

## Decision

1. Add `SqliteArtifactStore.backfillUnambiguousTargets(repoPath)` using the same rules as `resolveUnambiguousArtifactId` / the ADR-0026 backfill script (unique name, then unique preferred type).
2. Call it at the **end of every successful `indexRepo`** (before job complete), so incremental and full both repair stale dangling edges.
3. Keep resolve-at-write in `writeBatch` (no behavior change). Keep the offline `.cjs` as a repair tool when MCP holds a lock.
4. Do **not** open explore-lite / multi-hop in this ADR.

## Non-goals

- Resolving ambiguous names (e.g. many `GetById` / `Update` methods)
- Fixing C# type-tag misclassification (`OasisEController` as `method`) — separate follow-on
- Lexical ranking bury of interface vs members (`IOasisEService`) — separate
- explore-lite / impact / new MCP tools
- messIA / answer / embeddings

## Phases

- [x] Phase 1 — `backfillUnambiguousTargets` on store + invoke from `IndexOrchestrator`; unit test stale-DB repair without rewriting edges
- [x] Phase 2 — Build; backfill live `alora-plus`; smoke `OAExportE` outbound `IOasisExporter` **targetId 67246**; resolved **26920** / dangling 101311
- [x] Phase 3 — CONTINUITY + dogfood gap note; CLOSEOUT (archive)

## Exit criteria

- [x] `npm test` green (254 tests)
- [x] Stale fixture: dangling unique interface gains `target_id` after `backfillUnambiguousTargets` alone
- [x] Live `alora-plus`: resolved **26920**; `neighbors(OAExportE#67344, out)` → `IOasisExporter` with `targetId`
- [x] No new MCP tools; no answer/semantic changes

## Pending decisions and gaps

### Core pending

- None for this ADR

### Open questions

- None

### Nice-to-have (deferred)

- CLI-only `--backfill-targets` without walk
- Type-tag fix for ctor-as-`method`
- Interface lexical ranking bury (`IOasisEService`)
- `IndexProgress.edgesResolved` telemetry
