# ADR-0019 — Workspace sync and auto-index policy (post-install)

**Status:** Pending  
**Date:** 2026-07-27  
**Architect:** DEFER vs Beta lexical-search exit (post-install; after 0016). Any embeddings / Ollama / answer work is **DEFER** further — Beta = search without LLM; eval local LLM later only if worth it.  
**Depends on:** [ADR-0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md) (MCP roots as primary index-unit discovery at runtime)  
**Related:** [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md) (distribution), [ADR-0018](../Archive/adr/0018-interactive-setup-multi-client-mcp.md) (setup persists auto-index default — **Implemented**), [ADR-0020](../Archive/adr/0020-durable-index-jobs-resume-on-boot.md) (index job record, lock, resume-on-boot substrate for background work — **Implemented**)  
**Docs:** [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md)

## Objective

Separate **one-time MCP install** from **ongoing workspace operation**: when a multi-root workspace opens, StarGate discovers index units via MCP roots (ADR-0016), with a CLI fallback that reads `.code-workspace` (JSONC) for plan/sync/enable — plus an explicit, observable **auto-index policy** (default `ask`, never silent by default).

## Context

### Evidence

- Global MCP registration (ADR-0017/0018) is install-time only. Pinning `STARGATE_WORKSPACE_ROOT` at global install conflicts with multi-root IDE workspaces.
- ADR-0016 makes **client roots** the primary runtime model; nested `.git` discovery is secondary.
- VS Code / Cursor multi-root workspaces use a `.code-workspace` file listing folders; operators still need a **CLI path** when MCP roots are unavailable or for scripted maintenance.
- Indexing can be slow; operators rejected silent background indexing — they want policy control and observable progress (`stargate_status`).

### Assumptions

- One SQLite index per folder remains (ADR-0001); vertical search unchanged.
- Auto-index means **text** specialist at minimum for missing indexes (`missing-text` policy level); `code` / profiles remain explicit or future policy levels.
- Background work uses **concurrency 1** for operator laptops (lexical index load). Ollama/embeddings concurrency is irrelevant until post-Beta LLM eval (**DEFER**).

### Decision drivers

- Roots-first at runtime; `.code-workspace` parsing is a **CLI fallback**, not the primary MCP code path.
- Policy storage is simple JSON files with clear precedence.
- Default during setup (ADR-0018): **`ask`**, not off and not silent on.

## Decision

1. **Runtime (MCP):** On session start, index units come from `roots/list` per ADR-0016. The MCP server does **not** primarily rely on parsing `.code-workspace` internally.
2. **CLI workspace commands** (path-explicit ops, no fake roots protocol):
   - `stargate-sdd workspace plan` — read `.code-workspace` (JSONC), resolve relative folder paths, list index units, `hasIndex` / missing-text status per unit
   - `stargate-sdd workspace sync` — apply policy: index missing text-only (or configured level) for units in the plan
   - `stargate-sdd workspace enable` — write or update workspace-local policy file (see below) without silently indexing unless policy allows
3. **Auto-index policy levels:** `off` | `ask` | `missing-text` (initial set; extensible later for `code` / profiles via new ADR if needed).
4. **Policy storage and precedence:**
   - User: `~/.stargate-sdd/config.json`
   - Workspace: `<workspace-root-or-first-folder>/.stargate-sdd.json` (exact anchor documented in Phase 1; prefer workspace file directory when `.code-workspace` is passed)
   - Precedence: **workspace > user > off** (implicit default when no files)
5. **Setup default (ADR-0018):** `--auto-index ask` — wizard prompts before enabling workspace or user policy; no silent default to `missing-text`.
6. **Background indexing:** When policy triggers async work, run with **concurrency 1** using the durable job / lock / resume model from [ADR-0020](./0020-durable-index-jobs-resume-on-boot.md); progress and errors observable via `stargate_status` (and CLI exit codes for synchronous `workspace sync`). Prefer resume-on-boot over assuming the IDE process stays alive.
7. **Non-goals here:** Changing MCP tool count; ranked multi-repo search; auto-rewriting client MCP config; defining the job state machine (ADR-0020).

## Non-goals

- Parsing `.code-workspace` inside the MCP adapter as the primary discovery mechanism
- Silent full-workspace index on every folder open
- Auto-install MCP entries (ADR-0018)
- `search_global` or cross-repo ranked merge
- Embedding provider changes / Ollama / messIA / `stargate_answer` (**DEFER** — Beta = search without LLM)

## Phases

- [x] Phase 1 — **Policy schema and resolution:** Define JSON shapes for user + workspace config; precedence helper; tests for workspace > user > off.
- [x] Phase 2 — **JSONC workspace reader:** Parse `.code-workspace` folders; resolve relative paths; unit tests with multi-root fixtures.
- [x] Phase 3 — **`workspace plan`:** CLI command listing units, index presence, and effective policy; no writes.
- [x] Phase 4 — **`workspace sync`:** Index missing **lexical text** only when policy is `missing-text` or after `--yes` confirm when `ask`; concurrency 1 via ADR-0020; status observable. No embeddings / Ollama requirement (**DEFER**).
- [x] Phase 5 — **`workspace enable`:** Persist workspace policy; integrate optional prompt from ADR-0018 setup.
- [ ] Phase 6 — **Docs and operator guide:** Document roots-first runtime vs CLI fallback; VS Code multi-root smoke; link from CONTINUITY.

## Exit criteria

- `npm test` green; tests cover policy precedence, JSONC parse, and sync respecting `off` / `ask` / `missing-text`.
- With ADR-0016 Phase 2+ landed, MCP session discovers folders without reading `.code-workspace`.
- CLI `workspace plan` matches IDE folder list for a sample `.code-workspace` file.
- `workspace sync` under `missing-text` indexes only units lacking text index; `off` performs no index; `ask` requires confirmation.
- Background jobs respect concurrency 1; `stargate_status` reflects in-progress indexing.
- Operator docs describe post-install workflow separately from global setup.

## Pending decisions and gaps

### Core pending

- Implement after ADR-0016 Phase 1 (contract) at minimum; full value requires ADR-0016 Phase 2 (roots integration).
- Anchor file location for workspace policy when only a loose folder is opened (no `.code-workspace`).

### Open questions

- CLI `workspace sync`: default **blocking** for scripted ops; optional background only after ADR-0020 Phase 2+ (same lock/job record). Resolved direction: do not invent a parallel worker — reuse ADR-0020.
- `ask` confirmation UX: **resolved** — non-interactive `--yes` / `-y` confirms; without it sync exits with `WorkspaceSyncNeedsConfirmError`.
- Workspace policy anchor: **resolved** — `.stargate-sdd.json` next to `.code-workspace` directory, or folder root when no workspace file (`workspacePolicyRoot`).
- Setup write target: **resolved** — project setup writes workspace `.stargate-sdd.json` under `--target`; `--global` writes user `~/.stargate-sdd/config.json`. Override anytime via `workspace enable`.
- ADR-0020 resume-on-boot vs `ask`: **resolved** — resume only continues jobs already started (prior operator action); `ask`/`off` never auto-starts new sync jobs on boot.

### Nice-to-have

- `workspace plan --json` for scripting
- Watch mode (debounced re-sync on folder save) — coordinate with ADR-0020 Phase 4 opt-in FS watcher; do not duplicate watchers
- Policy level `missing-text+code` behind explicit ADR

## Next-session prompt

1. **Starting state:** ADR-0020 **Implemented**. ADR-0019 Phases 1–5 done (`plan`/`sync`/`enable` + setup persist). `npm test` green.
2. **Session objective:** ADR-0019 **Phase 6** — operator docs (roots-first vs CLI fallback) → CLOSEOUT.
3. **Core pending:** Phase 6 docs + archive. **Open questions:** none blocking. **Nice-to-have:** `--json` plan; watcher.
4. **Exit criteria:** Docs describe post-install workflow; ADR Status Implemented → Archive; CONTINUITY refreshed.
