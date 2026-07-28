# ADR-0020 — Durable index jobs and resume-on-boot

**Status:** Pending  
**Date:** 2026-07-27  
**Architect:** DEFER — does not unblock Beta lexical text/code search (search without LLM) or ADR-0017 publish; schedule after 0017 CLOSEOUT (and preferably after operator lexical smoke proves the gap). Embedding drain / Ollama paths in this ADR are **DEFER** further — eval local LLM later only if worth it. User-approved intake.  
**Related:** [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md) (MCP smoke surfaces the gap), [ADR-0019](./0019-workspace-sync-auto-index-policy.md) (auto-index / concurrency consumes this job model), [ADR-0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md) (independent)  
**Docs:** [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md)

## Objective

Make indexing **resilient across MCP / IDE session boundaries**: if VS Code (or any MCP client) stops the stdio server mid-index, durable progress is kept, and the **next** MCP boot or CLI invocation **resumes** unfinished work — without claiming a always-on OS daemon for v1.

## Context

### Evidence

- Today `stargate_index` runs **in-process** inside the MCP stdio Node process (`await` in the tool handler). When the extension host shuts down, the process dies and the run stops.
- Lexical writes to `<repo>/.StarGate-SDD/index.sqlite` are already incremental (`file_state` / dirty hashes); embeddings already use a queue + `resumeEmbeddings`.
- Operator expectation from beta smoke: “closing VS Code should not lose the indexing effort.” Closing the IDE **cannot** keep the same stdio process alive; the product contract must be **resume across sessions**, not a silent forever-worker.
- Conceptual reference (consultation only — **not** SoT, **no** runtime dependency): skills-graph patterns — durable SQLite queue, fire-and-forget drain after `connect`, `pendingCollections`-style resume flag, opt-in FS watcher **while** the server is up, and explicit avoidance of multi-process SQLite writers for the same DB. Detached spawn is used there for **external** daemons (e.g. Ollama), not for their own indexer.

### Assumptions

- One SQLite DB per repo remains ([ADR-0001](../Archive/adr/0001-one-db-per-repo.md)).
- Seven MCP tools remain; behavior of `stargate_index` / `stargate_status` may grow fields, not new tools.
- Windows is a primary operator OS; any later detach path must use `windowsHide` and careful stdio handling.
- Beta north star (MCP install + multi-repo **lexical** text/code search, no LLM) stays higher priority than this ADR unless the user reorders.

### Decision drivers

- KISS: prefer **resume-on-boot + pending job** over Windows Service / pm2 / always-on daemon.
- Single writer per repo (lock) to avoid `SQLITE_BUSY`.
- Lexical searchable ASAP; embeddings remain **DEFER** (post Beta LLM eval) — do not block lexical resume on embedding drain.
- Observer = `stargate_status` (+ optional log file), not a new MCP tool.

## Decision

1. **Product contract (v1):** “Survive IDE close” means **durable progress + resume when MCP/CLI runs again**, not “index continues while the IDE is closed” as the default guarantee.
2. **Pending / interrupted job record** per repo under `.StarGate-SDD/` (JSON file and/or SQLite meta — Phase 1 chooses one shape). States at minimum: `running` | `interrupted` | `completed` | `failed`. Starting `stargate_index` sets `running`; clean finish → `completed`; process death leaves `running`/`interrupted` for resume detection.
3. **Resume-on-boot:** After MCP `connect`, fire-and-forget (non-blocking handshake): if a repo in the workspace has an unfinished job, continue **incremental** lexical index. Embedding drain on boot is **DEFER** (post Beta; search without LLM). Tools must list immediately; `stargate_status` reports in-progress work.
4. **CLI parity:** `stargate-sdd index` (and optional `--resume`) is the same code path; operators can finish large repos from a terminal without the IDE.
5. **Single-writer lock:** One active index job per repo (lock file or equivalent). Concurrent second start is rejected or queued with a clear error.
6. **Embeddings (DEFER):** Existing queue + `resumeEmbeddings` may remain in code; do **not** invest in boot/opportunistic drain for Beta. Revisit only after lexical Beta if local LLM/embeddings prove worth it. Do not spawn a second process solely to drain embeddings against an open MCP writer without a lock design.
7. **FS watcher (opt-in, later phase):** Debounced reconcile **while MCP is up** only (feeds ADR-0019 freshness). Watcher dies with the MCP process — documented explicitly.
8. **Out-of-process detach (optional later phase):** Only if product insists on “finish lexical now with IDE closed.” Spawn the **CLI** `index` with `detached` + lock + log; MCP returns `{ jobId, status: 'started' }`. Default remains in-process + resume-on-boot until that phase is approved.
9. **Non-goals for this ADR:** Windows Service, pm2 as product dependency, new MCP tools, skills-graph runtime or docs as SoT.

## Non-goals

- Always-on OS service / Task Scheduler installer
- Multi-process concurrent writers on the same `index.sqlite`
- Changing the seven-tool MCP surface
- Auto-index policy / workspace plan-sync (ADR-0019) — this ADR only supplies the job/resume substrate
- Embedding provider changes / boot embedding drain as Beta work (**DEFER** — search without LLM)

## Phases

- [ ] Phase 1 — **Job record + lock:** Persist per-repo index job state under `.StarGate-SDD/`; single-writer lock; unit tests for state transitions and concurrent start rejection.
- [ ] Phase 2 — **Resume-on-boot + CLI resume (lexical only):** MCP post-`connect` fire-and-forget resume of interrupted **lexical** index jobs; CLI `index` / `--resume` shares the path; handshake not blocked; `stargate_status` exposes job fields. Boot / opportunistic `resumeEmbeddings` drain is **out of Phase 2** (DEFER — non-blocking).
- [ ] Phase 3 — **Docs + operator contract:** Document “close IDE → resume on reopen”; **lexical-first** resume (embeddings drain **DEFER**); update zero-to-operator troubleshooting (Stopped MCP ≠ lost progress when resume lands).
- [ ] Phase 4 — **Opt-in FS watcher (optional):** Debounced file reconcile while MCP is running; config flag default off; never required for Phase 1–3 exit.
- [ ] Phase 5 — **Optional detached CLI worker:** Only if still required after Phase 2 — `stargate_index` may return immediately with `jobId` when `background: true`; child = CLI; lock + log; cancel/status via PID/job record. Default remains sync+resume unless explicitly flipped by a follow-up decision.

## Exit criteria

- `npm test` green; tests cover job state, lock, and resume detection (no second writer).
- Killing the MCP process mid-**lexical**-index leaves a recoverable job; next MCP boot or CLI `--resume` completes incremental **lexical** work without full reparse of clean files.
- `stargate_status` shows active/last job (`state`, timestamps, optional progress counters).
- Operator docs state the v1 contract clearly (resume across sessions ≠ daemon while IDE closed) and that **embedding drain / `resumeEmbeddings` on boot is DEFER** (non-blocking for Implemented).
- No new MCP tools; ADR-0019 can reference this job model for concurrency 1 **lexical** background work.
- Phase 4–5 may remain open at CLOSEOUT if marked deferred with owner — Phases 1–3 (lexical job/resume/docs) are the minimum for Implemented; embedding paths must not gate CLOSEOUT.

## Pending decisions and gaps

### Core pending

- Exact storage: JSON `index-job.json` vs SQLite meta table (prefer one; KISS).
- Whether `stargate_index` stays **await**-to-completion by default after Phase 2 (recommended: yes) or switches to async-by-default (requires UX + status discipline).
- Schedule relative to ADR-0017 CLOSEOUT — do not start Phases 1–3 until user schedules this ADR (DEFER vs beta).

### Open questions

- Resume scope on boot: all repos under `STARGATE_WORKSPACE_ROOT` / roots, or only the repo that left `interrupted`?
- Cancel API in v1 (`index --cancel` / status action) or kill-by-lock only?
- Interaction with ADR-0019 `ask` policy: does resume-on-boot require prior operator consent for that repo?

### Nice-to-have

- Structured progress file for live `filesParsed` / `filesTotal` without polling SQLite heavily
- Detached Phase 5 as default for large repos only (heuristic)
- Log rotation under `.StarGate-SDD/logs/`

## Next-session prompt

1. **Starting state:** ADR-0020 approved intake (Pending) — **DEFER** vs Beta lexical exit. Code still awaits index inside MCP; no job record / resume-on-boot. Beta critical path = MCP install + lexical text/code search (no LLM). Embedding drain / `resumeEmbeddings` = DEFER further. Conceptual patterns consulted from skills-graph; **no** skills-graph dependency.
2. **Session objective:** Do **not** implement until scheduled after Beta lexical exit / 0017 CLOSEOUT (unless user reprioritizes). First execution: **Phase 1 only** — job record + lock + tests (lexical job model; no embedding drain work).
3. **Core pending:** Storage shape; default await vs async. **Open questions:** boot resume scope (lexical only); cancel; 0019 consent. **Nice-to-have / DEFER:** Phase 4 watcher; Phase 5 detach; boot embedding drain.
4. **Exit criteria (first session):** Phase 1 complete — lock + state machine tested; no MCP boot behavior yet; no embeddings work.
