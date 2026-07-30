# Durable index jobs (ADR-0020)

**Status:** Implemented (Phases 1–3). Phases 4–5 (FS watcher, detached CLI worker) deferred.

## Contract (v1)

“Survive IDE close” means **durable progress + resume when MCP/CLI runs again**, not an always-on daemon while the IDE is closed.

| Artifact | Path | Role |
|----------|------|------|
| Job record | `<repo>/.StarGate-SDD/index-job.json` | States: `running` \| `interrupted` \| `completed` \| `failed` |
| Lock | `<repo>/.StarGate-SDD/index-job.lock` | Single writer per repo (PID); stale lock → `interrupted` |

## Resume

- **MCP:** after `connect`, fire-and-forget `resumeInterrupted` for repos under `STARGATE_WORKSPACE_ROOT` / cwd that are `interrupted` (lexical only; `resumeEmbeddings: false`).
- **CLI:** `stargate-sdd index --resume` [path] — same path.
- **Status:** `stargate_status` / CLI `status` includes `repos[].indexJob` and lexical readiness. Product cut omits `providers`, `embeddingQueue`, and `semanticReady` (no Ollama/messIA health probes). When `indexJob.error` looks like SQLite lock (`database is locked` / `SQLITE_BUSY`), status adds `indexJob.hint` (multi-MCP / close duplicate hosts).

In-process callers for the same repo are queued; a live lock from another process is rejected (`IndexJobBusyError`).

## Non-goals (deferred)

- Opt-in FS watcher while MCP is up (Phase 4)
- Detached CLI worker / `background: true` (Phase 5)
- Boot embedding drain (DEFER — search without LLM)
