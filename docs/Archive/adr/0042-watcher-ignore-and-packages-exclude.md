# ADR-0042 — Watcher ignore harden + NuGet `packages/` walk skip

**Status:** Implemented  
**Date:** 2026-08-06  
**Architect:** NOW — improves lexical/graph index freshness efficiency (watcher product cut); cuts wasteful warm-walk cost on alora-plus NuGet trees; no LLM / messIA.  
**Related:** [ADR-0040](./0040-fs-watcher-auto-reindex.md) (FS watcher), [ADR-0029](./0029-code-hard-skip-text-exclude.md) (code hard-skip), [ADR-0022](./0022-per-repo-text-exclude-paths.md) (text-exclude), [ADR-0030](./0030-indexer-latency-cheap-change-detection.md) (cheap dirty)

## Objective

Stop two operator-visible inefficiencies on alora-plus (and similar .NET units):

1. **Walk noise:** index walks NuGet `packages/` (~16k dll/xml/nupkg) even when nothing is dirty — warm noop still pays full walk cost.
2. **Watcher cascade:** reindex writes under `.StarGate-SDD/` / sqlite / job lock files re-trigger `watch reindex` (feedback loop across companion units).

## Context

### Evidence

- Operator MCP logs: FS watcher works (ADR-0040), but warm reindex still enumerates `packages/`.
- Ranking already deprioritizes `packages/` / `node_modules/` (`VENDOR_PATH_PREFIXES`); walk `ignoreDirs` already skips `node_modules` but **not** `packages`.
- Default `ignoreDirs` includes `.StarGate-SDD`, yet Windows watch events can still re-dirty units (case / basename-only / sqlite sidecar names). Debounce alone does not break write→watch→reindex loops.

### Assumptions

- NuGet restore folder basename `packages` is never product source worth indexing (same class as `node_modules`).
- Debounce (ADR-0040) stays; no new daemon / MCP tools.

### Decision drivers

- KISS: extend default `ignoreDirs` + watcher ignore helpers; reuse existing walk skip.
- Belt+suspenders: watcher also ignores index artifact basenames even if path segments are mis-reported.

## Decision

1. **Walk / default excludes:** add `packages` to default `indexing.ignoreDirs` so code/text/db discovery walks hard-skip the directory (same mechanism as `node_modules`).
2. **Built-in text/code exclude segments:** add `packages` to `BUILTIN_TEXT_EXCLUDE_SEGMENTS` so skipPath / ranking exclude path identity stays consistent if a path is ever seen outside walk skip.
3. **Watcher harden:** case-insensitive ignore-dir segment match; additionally ignore changes whose basename matches index artifacts (`index.sqlite*`, `index-job.json`, `index-job.lock`, sqlite `-wal`/`-shm`/`-journal` sidecars). Keep ignoring configured ignore dirs (incl. `.StarGate-SDD`, `node_modules`, `packages`).
4. **Non-goals:** no detached daemon; no debounce redesign; no alora-only seed required when global defaults suffice.

## Non-goals

- New MCP tools / status schema
- chokidar / OS service
- LLM / embeddings / answer
- Auto `.gitignore` parser
- Removing ranking vendor penalty (harmless leftover)

## Phases

- [x] Phase 1 — **ADR + defaults:** draft this ADR; add `packages` to `ignoreDirs` + built-in exclude segments.
- [x] Phase 2 — **Watcher harden:** case-insensitive segment ignore + index-artifact basename ignore; unit tests.
- [x] Phase 3 — **Verify + closeout:** `npm test` (+ build); CONTINUITY + Archive move.

## Exit criteria

- [x] Default config `ignoreDirs` includes `packages` (and existing `.StarGate-SDD` / `node_modules`).
- [x] Built-in exclude segments include `packages`.
- [x] Watcher does not enqueue dirty units for `.StarGate-SDD/**` or index artifact basenames (unit tests).
- [x] Focused unit tests green; full `npm test` green; build green.
- [x] CONTINUITY + adr README updated; ADR Status Implemented and moved to Archive.

## Pending decisions and gaps

### Core pending

- (none — closed)

### Open questions

- (none)

### Nice-to-have

- Operator smoke on alora-plus: warm reindex logs show no `packages/` walk; single edit does not cascade companion reindexes from index writes alone.

## Next-session prompt

1. **Starting state:** ADR-0042 Implemented/Archived. Default `ignoreDirs` + watcher ignore harden shipped.
2. **Session objective:** Optional alora-plus operator smoke (warm reindex / no cascade); otherwise backlog only with explicit OK.
3. **Core pending:** none. **Open questions:** none. **Nice-to-have:** operator smoke.
4. **Exit criteria:** N/A (closed).
