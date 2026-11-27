# Durable index jobs (ADR-0020) + FS watcher (ADR-0040 / ADR-0042)

**Status:** ADR-0020 Phases 1–3 Implemented. ADR-0040 Implemented (MCP FS watcher auto-reindex). ADR-0042 Implemented (watcher ignore harden + NuGet `packages/` walk skip). Phase 5 (detached CLI worker) still deferred.

## Contract (v1)

“Survive IDE close” means **durable progress + resume when MCP/CLI runs again**, not an always-on daemon while the IDE is closed.

| Artifact | Path | Role |
|----------|------|------|
| Job record | `<repo>/.StarGate-SDD/index-job.json` | States: `running` \| `interrupted` \| `completed` \| `failed` |
| Lock | `<repo>/.StarGate-SDD/index-job.lock` | Single writer per repo (PID); stale lock → `interrupted`; orphan reclaim when durable job is already terminal |

## Resume

- **MCP:** after `connect`, fire-and-forget `resumeInterrupted` for repos under the resolved roots (ADR-0057; skipped on `no_workspace_root`) that are `interrupted` (lexical only; `resumeEmbeddings: false`).
- **CLI:** `stargate-sdd index --resume` [path] — same path.
- **Status:** `stargate_status` / CLI `status` includes `repos[].indexJob` and lexical readiness. Product cut omits `providers`, `embeddingQueue`, and `semanticReady` (no embedding or LLM provider health probes). When `indexJob.error` looks like SQLite lock (`database is locked` / `SQLITE_BUSY`), status adds `indexJob.hint` (multi-MCP / close duplicate hosts).

In-process callers for the same repo are queued; a live lock from another process is rejected (`IndexJobBusyError`).

**Orphan lock reclaim:** if `index-job.lock` remains after the durable job is already `completed` or `failed` (same or different `jobId` — e.g. crash between `wx` lock create and `index-job.json` write, or failed `releaseLock`), reconcile clears the lock and does **not** rewrite the terminal job to `interrupted`. An alive lock PID (long-lived MCP node) must not block reclaim when the durable record is already terminal.

## FS watcher auto-reindex (ADR-0040)

While the **MCP stdio server** is running, StarGate watches resolved index-unit roots (`discovery.json` units, MCP roots, or tool / cwd roots) and, after a debounce, runs **incremental** lexical index (`full: false`). Branch switches / `git checkout` are covered because they change files on disk; dirty detection remains ADR-0030 mtime/size.

| Env | Default | Meaning |
|-----|---------|---------|
| `STARGATE_WATCH` | on (unset) | Set `0` / `false` / `off` / `no` to disable |
| `STARGATE_WATCH_DEBOUNCE_MS` | `1500` | Coalesce edit/checkout bursts |

- Ignores configured `indexing.ignoreDirs` (includes `.StarGate-SDD`, `node_modules`, `packages`, `.git`, …) to avoid write loops and NuGet walk noise (ADR-0042).
- Additionally ignores index artifact basenames (`index.sqlite*`, `index-job.json`, `index-job.lock`) even when Windows reports basename-only events.
- Cross-process lock busy → log and skip (MCP stays up); in-process jobs still queue per ADR-0020.
- CLI does **not** start a watcher. No new MCP tools. No embeddings drain.
- Two MCP hosts watching the same repo can contend on `index-job.lock` / SQLite — close duplicates.

## Non-goals (still deferred)

- Detached CLI worker / `background: true` (ADR-0020 Phase 5)
- Boot embedding drain (DEFER — search without LLM)
- Always-on OS service / HTTP job multiplex
- Exposing `watcher: { enabled, roots }` on `stargate_status` (stderr logs suffice for v1)
