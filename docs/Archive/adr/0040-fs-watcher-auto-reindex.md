# ADR-0040 — FS watcher auto-reindex (MCP lifecycle)

**Status:** Implemented  
**Date:** 2026-08-06  
**Architect:** NOW — index freshness after edits and `git checkout` / branch switches reduces false negatives/positives in lexical search and graph neighbors; no LLM / messIA; extends ADR-0020 Phase 4 (was DEFER) under MCP lifecycle only.  
**Related:** [ADR-0020](./0020-durable-index-jobs-resume-on-boot.md) (job + lock + resume), [ADR-0030](./0030-indexer-latency-cheap-change-detection.md) (mtime/size dirty path), [ADR-0019](./0019-workspace-sync-auto-index-policy.md) (auto-index policy; do not duplicate watchers), [ADR-0016](./0016-mcp-roots-multi-folder-index-units.md) (roots)  
**Docs:** [`../../design/durable-index-jobs.md`](../../design/durable-index-jobs.md)

## Objective

While the MCP stdio server is up, optionally watch resolved index-unit roots and **debounce → incremental reindex** so search/neighbors stay current after file edits and branch switches (checkout mutates files on disk; the existing mtime/size dirty path covers that without a git hook).

## Context

### Evidence

- ADR-0020 Phases 1–3 shipped durable jobs + resume-on-boot; **Phase 4 FS watcher was deferred**.
- ADR-0030 already short-circuits warm walks via FS mtime/size — watcher only needs to **trigger** incremental `indexRepo`, not invent a new dirty model.
- Stale indexes after edits or `git checkout` cause operator false negatives/positives on `stargate_search` / `stargate_neighbors`.
- Code SoT today: no `fs.watch` / chokidar under `src/`; resume hooks live in `src/adapters/mcp/server.ts`.

### Assumptions

- MCP process lifetime is the watch window (not an OS daemon). When the IDE stops MCP, watching stops; resume-on-boot still recovers interrupted jobs.
- Per-repo `index-job.lock` + in-process queue remain the concurrency SoT (ADR-0020).
- Global MCP + active-workspace context (ADR-0041) is a related workstream, not this ADR’s implementation scope.

### Decision drivers

- KISS: extend MCP lifecycle + existing `IndexUseCase` / orchestrator — no parallel daemon, no HTTP multiplex, no new MCP tools.
- Prefer Node `fs.watch` (recursive where supported) over adding chokidar.
- Watcher must ignore `.StarGate-SDD` / configured ignore dirs to avoid write loops.

## Decision

1. **MCP-only FS watcher** started after `connect` (alongside resume-on-boot). Scope = resolved unit paths from MCP roots and/or `STARGATE_WORKSPACE_ROOT` + `STARGATE_EXTRA_ROOTS` (refresh when roots change).
2. **Default ON** while the MCP server runs; disable with `STARGATE_WATCH=0` / `false` / `off` / `no`. Explicit `STARGATE_WATCH=1` / `true` / `on` / `yes` forces on.
3. **Debounce** (default **1500 ms**, override `STARGATE_WATCH_DEBOUNCE_MS`) coalesces bursts (saves, checkout, rebuilds).
4. On settle: map changed paths → owning index unit (longest path prefix), then **incremental** `index.execute` (`full: false`, lexical specialists via discovery defaults). No embeddings drain.
5. **Locks:** reuse `withIndexJobExclusive` / `index-job.lock`. On `IndexJobBusyError` (other process), log and skip/retry after next debounce — do not crash MCP.
6. **No new MCP tools.** Observability via stderr logs; `stargate_status` watcher schema deferred (nice-to-have).
7. **Non-goals here:** detached CLI worker (ADR-0020 Phase 5), always-on OS service, messIA/embeddings.

## Non-goals

- Heavy daemon / pm2 / HTTP job multiplex
- New MCP tools or Codegraph aliases
- Boot embedding drain / semantic modes
- Git hooks as the primary trigger (checkout is covered by FS events)
- Global MCP + active workspace context implementation (ADR-0041)

## Phases

- [x] Phase 1 — **Config + watcher module:** `watch` config / env; path→repo mapping; debounce; ignore dirs; unit tests with injectable `watch` API.
- [x] Phase 2 — **MCP wire-up:** start after connect; refresh roots on `roots/list_changed`; trigger incremental index; handle busy lock; English logs.
- [x] Phase 3 — **Docs + verify + closeout:** design note + install/smoke env docs; Archive closeout authorized.

## Exit criteria

- [x] Watcher can be disabled via `STARGATE_WATCH=0`; default enables under MCP.
- [x] Debounced FS events under a unit root trigger incremental index (not full by default).
- [x] Ignored dirs (incl. `.StarGate-SDD`) do not cause reindex loops.
- [x] Cross-process lock busy does not crash the MCP server.
- [x] No new MCP tools; no embeddings/messIA work.
- [x] `npm test` green with focused watcher unit tests + full suite.
- [x] Design doc + install/smoke guides document `STARGATE_WATCH` / debounce.
- [x] Formal closeout: Status Implemented + move to `docs/Archive/adr/`.

## Pending decisions and gaps

### Core pending

- (none — closed)

### Open questions

- Should `stargate_status` expose `watcher: { enabled, roots }`? — deferred; stderr suffices for v1.
- Re-watch when only `STARGATE_EXTRA_ROOTS` changes without MCP roots notification? — env is process-static; roots refresh covers IDE folder changes.

### Nice-to-have

- ADR-0020 Phase 5 detached CLI worker (still DEFER).
- Wire `STARGATE_WATCH` into setup wizard defaults (optional).

## Next-session prompt

1. **Starting state:** ADR-0040 Implemented/Archived. Watcher default on under MCP; `STARGATE_WATCH=0` disables.
2. **Session objective:** Optional operator smoke (edit/checkout → stderr reindex) if desired; otherwise backlog only with explicit OK.
3. **Core pending:** none. **Open questions:** status schema. **Nice-to-have:** setup wizard env; Phase 5 detach.
4. **Exit criteria:** N/A (closed).
