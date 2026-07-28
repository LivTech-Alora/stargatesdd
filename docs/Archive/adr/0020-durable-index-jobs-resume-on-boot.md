# ADR-0020 — Durable index jobs and resume-on-boot

**Status:** Implemented  
**Date:** 2026-07-27  
**Implemented:** 2026-07-28  
**Architect:** DEFER vs Beta at intake; executed after Beta lexical exit (user continue). Embedding drain / Ollama paths remain **DEFER**.  
**Related:** [ADR-0017](./0017-operator-distribution-npx-init.md), [ADR-0019](../../adr/0019-workspace-sync-auto-index-policy.md) (consumes this job model), [ADR-0016](./0016-mcp-roots-multi-folder-index-units.md)  
**Docs:** [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md), [`../design/durable-index-jobs.md`](../design/durable-index-jobs.md)

## Objective

Make indexing **resilient across MCP / IDE session boundaries**: if VS Code (or any MCP client) stops the stdio server mid-index, durable progress is kept, and the **next** MCP boot or CLI invocation **resumes** unfinished work — without claiming a always-on OS daemon for v1.

## Decision (shipped)

1. **v1 contract:** resume across sessions ≠ daemon while IDE closed.
2. **Storage:** JSON `<repo>/.StarGate-SDD/index-job.json` + `index-job.lock` (PID single-writer).
3. **States:** `running` | `interrupted` | `completed` | `failed`. Dead PID → reconcile to `interrupted`.
4. **Resume-on-boot:** MCP post-`connect` fire-and-forget `resumeInterrupted` (lexical only; `resumeEmbeddings: false`).
5. **CLI:** `stargate-sdd index --resume` shares the same path.
6. **Status:** `repos[].indexJob` on `stargate_status` / CLI `status`.
7. **Concurrency:** in-process queue per repo; live cross-process lock → `IndexJobBusyError`.
8. **`stargate_index` default:** still await-to-completion (sync).

## Non-goals

- Always-on OS service / pm2
- Multi-process concurrent writers on the same `index.sqlite`
- New MCP tools
- ADR-0019 auto-index policy
- Boot embedding drain (**DEFER**)

## Phases

- [x] Phase 1 — **Job record + lock:** JSON job + lock; unit tests; wired into `IndexOrchestrator`.
- [x] Phase 2 — **Resume-on-boot + CLI resume (lexical only):** MCP post-connect resume; CLI `--resume`; `stargate_status` job fields. Embedding drain out of scope.
- [x] Phase 3 — **Docs + operator contract:** zero-to-operator troubleshooting; design note; README CLI.
- [~] Phase 4 — **Opt-in FS watcher:** **Deferred** — backlog / ADR-0019 freshness; not required for Implemented.
- [~] Phase 5 — **Optional detached CLI worker:** **Deferred** — reopen only if product requires index-while-IDE-closed.

## Exit criteria

- [x] `npm test` green; job state, lock, resume, status coverage.
- [x] Interrupted job recoverable via resume / next MCP boot path (lexical incremental).
- [x] `stargate_status` shows `indexJob`.
- [x] Operator docs state v1 contract; embedding drain DEFER.
- [x] No new MCP tools.
- [x] Phase 4–5 deferred with owner = backlog (ADR-0019 / product ask).

## Pending decisions and gaps

### Core pending

- None for Implemented minimum (Phases 1–3).

### Open questions

- Cancel API in v1 (`index --cancel`) or kill-by-lock only? — **deferred** (kill-by-lock / process death sufficient).
- Interaction with ADR-0019 `ask` policy: does resume-on-boot require prior operator consent? — **owned by ADR-0019**.

### Nice-to-have / deferred

- Phase 4 FS watcher; Phase 5 detached worker; boot embedding drain; log rotation.

## Next-session prompt

1. **Starting state:** ADR-0020 **Implemented** (Phases 1–3; 4–5 deferred). `npm test` green.
2. **Session objective:** Next pending ADR — **0019** (workspace sync / auto-index; consumes 0020 job model), or **0021** Phase 2+ if scheduled.
3. **Core pending:** 0019 consent vs resume-on-boot. **Open questions:** cancel API. **Nice-to-have:** Phase 4/5 of 0020.
4. **Exit criteria:** Do not expand without north-star filter; `npm test` green if changes land.
