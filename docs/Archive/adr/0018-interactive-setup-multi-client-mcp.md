# ADR-0018 — Interactive setup and multi-client MCP registration (VS Code-first)

**Status:** Implemented  
**Date:** 2026-07-27 (closed 2026-07-28)  
**Architect:** NOW — unblocks Beta MCP install exit item 1 (VS Code-first setup wizard). No LLM / answer / embeddings scope.  
**Depends on:** [ADR-0017](./0017-operator-distribution-npx-init.md) (package bins, `init`, `doctor`; Phase 2 publish DEFER — **Implemented**)  
**Related:** [ADR-0016](../../adr/0016-mcp-roots-multi-folder-index-units.md) (roots reduce env gymnastics), [ADR-0019](../../adr/0019-workspace-sync-auto-index-policy.md) (post-install workspace + auto-index; setup offers policy prompt only)  
**Docs:** [`../../guides/zero-to-operator-test.md`](../../guides/zero-to-operator-test.md)

## Objective

Give operators a **single VS Code-first onboarding path** — `stargate-sdd setup` — that registers StarGate across supported MCP clients with correct per-client JSON schemas, without silent multi-folder writes or mandatory `STARGATE_WORKSPACE_ROOT` on global install.

## Context

### Evidence

- ADR-0017 shipped low-level `init` (project `.cursor/mcp.json`, optional `--global` Cursor profile, `--client vscode` for `.vscode/mcp.json` with `servers` key). Default client remains `cursor`; docs still lead Cursor-first in places.
- `init` always sets `STARGATE_WORKSPACE_ROOT` in the server entry env block, including `--global` writes — conflicts with ADR-0016 roots-first model and the approved rule that **global registration must not pin workspace root**.
- Operators need one command for first-time install; power users still need `init` as the explicit file writer.
- MCP clients use **different config shapes and paths**:
  - VS Code: `.vscode/mcp.json` → top-level `servers`
  - Cursor: `.cursor/mcp.json` → `mcpServers`
  - Claude Code (project): `.mcp.json` → `mcpServers`
- VS Code documents `code --add-mcp` for user-level registration when the CLI is available.

### Assumptions

- VS Code is the **primary** validation target for setup defaults, docs, and manual smoke; Cursor and Claude Code are secondary compatibility targets.
- `setup` orchestrates detection, confirmation, and delegation to `init` (or thin client-specific writers); it does not replace `init`.
- Published package (`npx -y stargate-sdd`) is the default server entry after ADR-0017 Phase 2 publish; `--source` remains for contributors.

### Decision drivers

- Match operator expectation: one wizard, safe merges, explicit opt-in for multi-client and global scope.
- Align with ADR-0016: global MCP registration is install-only; workspace boundaries come from client roots (and ADR-0019 CLI helpers), not env pinned at install time.
- KISS: no postinstall hooks; no blind writes to `.claude/` or every editor folder.

## Decision

1. **Golden rule — VS Code first:** Primary MCP client for defaults, setup flow, operator docs, and pre-publish manual validation is **VS Code**. Cursor and Claude Code are supported with explicit `--clients` opt-in; they are not the default doc or wizard path.
2. **Add `stargate-sdd setup`** as the user-facing onboarding command. **Interactive wizard by default** (TTY); non-interactive via flags below.
3. **`setup` vs `init`:** `setup` = orchestration (detect clients, choose scope, confirm, optional auto-index policy prompt per ADR-0019). `init` = low-level JSON writer; `setup` calls `init` (or shared merge helpers) internally.
4. **CLI flags (automation):**
   - `--quick` — minimal prompts; apply safe defaults (still respect `--yes` / non-TTY rules)
   - `--global` — user-profile registration (per selected clients); **must not** set `STARGATE_WORKSPACE_ROOT` in the written entry
   - `--clients detected|all|cursor,vscode,claude-code` — default `detected`; `all` requires explicit confirmation or `--yes`
   - `--auto-index off|ask|missing-text` — default **`ask`** during setup (not silent); persisted per ADR-0019 when user confirms
   - `--yes` / `--force` — same semantics as `init` for overwrites
5. **Per-client writers (correct schema, not copy-paste):**
   - VS Code project: `<target>/.vscode/mcp.json` → `servers`
   - VS Code global: prefer official `code --add-mcp` when `code` is on PATH and supports it; else merge into user-profile MCP config (document exact path for the VS Code version under test)
   - Cursor project: `<target>/.cursor/mcp.json` → `mcpServers`
   - Cursor global: `%USERPROFILE%\.cursor\mcp.json` → `mcpServers` (existing ADR-0017 behavior + backup)
   - Claude Code project: `<target>/.mcp.json` → `mcpServers`
6. **Safety defaults:**
   - Reject blind writes to `.claude/` or all editor folders by default
   - Merge unrelated server keys; refuse replacing existing `stargate-sdd` without `--force`
   - Multi-client registration is **explicit opt-in** (`--clients` or wizard checkbox), not silent
7. **Server entry env:** Project-scoped writes may omit `STARGATE_WORKSPACE_ROOT` once ADR-0016 is available; until then, project writes may keep env for single-root fallback but **global writes omit it**. Amend ADR-0017 `init` behavior when implementing this ADR.
8. **Documentation cutover:** After implementation, operator guide and README lead with `stargate-sdd setup` (VS Code path first); `init` documented as advanced/low-level.

## Non-goals

- Implementing MCP `roots/list` (ADR-0016)
- Workspace `.code-workspace` sync or background indexing (ADR-0019)
- Silent global registration on `npm install`
- Cursor Marketplace / extension packaging
- Writing Claude Desktop or unknown client configs without an explicit client id
- Changing the seven MCP tools

## Phases

- [x] Phase 1 — **Contract and shared merge:** Extract or reuse `init` merge helpers; define `SetupArgs`, client detection, and per-client path/schema table; unit tests for schema keys and refuse-without-force.
- [x] Phase 2 — **`setup` command skeleton:** Register in `main.ts`; interactive wizard (client detect, project vs global, confirm); delegate to `init` for Cursor project path; `--yes` / non-TTY behavior.
- [x] Phase 3 — **VS Code-first paths:** Project `.vscode/mcp.json`; global via `code --add-mcp` with documented fallback; manual smoke on VS Code as primary exit for this phase.
- [x] Phase 4 — **Secondary clients:** Cursor global (backup retained); Claude Code project `.mcp.json`; `--clients detected|all|list`; no `.claude/` writes.
- [x] Phase 5 — **Global env policy:** Global entries omit `STARGATE_WORKSPACE_ROOT`; project entries align with ADR-0016 bridge (omit when roots expected, or document transitional env); update `init` parity where shared.
- [x] Phase 6 — **Docs and operator guide:** VS Code-first quick start via `setup`; ADR-0017 guide sections updated to reference setup; `doctor` hints when MCP config missing.

## Exit criteria

- `npm test` green; unit/integration tests cover merge, refuse, per-client schema keys, and global-without-workspace-root env.
- Operator can run `stargate-sdd setup` on a clean machine with VS Code and get a working MCP registration **without** hand-editing JSON (primary validation).
- Cursor and Claude Code project paths work when explicitly selected; unrelated servers preserved; overwrite requires `--force`.
- Global registration does not set `STARGATE_WORKSPACE_ROOT`.
- Operator docs lead with VS Code + `setup`; `init` remains documented for advanced use.

## Pending decisions and gaps

### Core pending

(none — closeout complete)

### Resolved at closeout

- **Manual VS Code smoke** — operator confirmed Phase 3 exit (7 MCP tools connected via `setup --yes --global --clients vscode`).
- **Global init env fix** — global writes omit `STARGATE_WORKSPACE_ROOT` (Phase 5); absorbed from ADR-0017 pending list.

### Deferred

- **npm publish (ADR-0017 Phase 2)** — registry auth blocked; pack/source + local `node dist/...` auto-detect sufficient for Beta.
- **ADR-0019 auto-index policy** — `setup --auto-index ask` scaffolded; workspace plan/sync/enable and persisted policy deferred to ADR-0019.
- **`doctor --target` client-aware hints** — current `doctor` mcp-config check ships; per-client repair hints deferred.
- **Project env omit `STARGATE_WORKSPACE_ROOT`** — transitional until ADR-0016 MCP roots land; global omits now.

### Open questions

- ~~Should `setup --quick` default `--clients` to `vscode` only or `detected`?~~ **Resolved (Phase 2):** `vscode` only when detected, else first detected client.
- ~~When both VS Code and Cursor are detected, does the wizard default checkboxes to VS Code only?~~ **Resolved (Phase 2):** yes — VS Code only.
- Transitional behavior: project `init`/`setup` env omit before ADR-0016 Phase 2 lands, or gate on feature flag? **Resolved (Phase 5):** project writes **keep** `STARGATE_WORKSPACE_ROOT` until ADR-0016 roots land; global writes omit it.

### Nice-to-have (deferred)

- `setup` dry-run mode printing planned writes without touching disk
- Detect existing `stargate-sdd` entry and offer repair vs skip
- Shell completion for `--clients`

## Next-session prompt

1. **Starting state:** ADR-0018 **closed** (2026-07-28). `npm test` green (149/149). VS Code manual smoke pass (7 tools connected). `stargate-sdd setup` ships VS Code-first wizard, global `code --add-mcp` + user-profile fallback, multi-client opt-in, global env omits `STARGATE_WORKSPACE_ROOT`.
2. **Session objective:** **ADR-0017 CLOSEOUT** on pack/source (npm publish DEFER until auth) or schedule **ADR-0016** (MCP roots / multi-folder index units) when post-Beta work is prioritized.
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** ADR-0017 CLOSEOUT — archive when user accepts pack/source for Beta or publish lands
   - **Open questions:** CLOSEOUT without registry publish? Transitional project env vs ADR-0016 roots
   - **Nice-to-have / DEFER:** ADR-0016 → 0020 → 0019; setup dry-run; npm publish; LLM/embeddings/answer paths
4. **Exit criteria:** ADR-0017 archived (or publish complete); Beta lexical exit items 1–5 remain green; no regression in `npm test`
