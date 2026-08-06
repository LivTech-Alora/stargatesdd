# ADR-0041 — Global MCP + active workspace context

**Status:** Implemented  
**Date:** 2026-08-06  
**Architect:** NOW — separates MCP process lifetime (global/user-profile server) from the Alora primary+companions map so lexical search/grep/neighbors resolve the correct index units without sticky `STARGATE_WORKSPACE_ROOT` / `EXTRA_ROOTS` on the global entry; no LLM / messIA; extends ADR-0016 resolution only.  
**Related:** [ADR-0016](./0016-mcp-roots-multi-folder-index-units.md) (roots), [ADR-0018](./0018-interactive-setup-multi-client-mcp.md) (global omits `WORKSPACE_ROOT`), [ADR-0019](./0019-workspace-sync-auto-index-policy.md), [ADR-0023](./0023-operator-client-claude-code-docs-hygiene.md) (VS Code + Claude Code first), [ADR-0040](./0040-fs-watcher-auto-reindex.md) (watcher — **out of scope here**)  
**Docs:** [`../../design/index-unit-roots.md`](../../design/index-unit-roots.md)

## Objective

Default operator install can register a **global** `stargate-sdd` MCP server (always running / host-managed) while the **active epic map** (primary + companions) lives in a machine-local pointer file written by pipeline verify / CLI activate. Global MCP without usable roots must fail **loud** (`no_active_context`) — never silent wrong-cwd search.

## Context

### Evidence

- Project `.mcp.json` today pins `STARGATE_WORKSPACE_ROOT` + `STARGATE_EXTRA_ROOTS` per epic; mixing process start with the repo map makes “fix Stopped MCP” fight “wrong epic pinned.”
- ADR-0018 already omits `STARGATE_WORKSPACE_ROOT` on `--global` registrations.
- ADR-0016 resolution: MCP roots → tool → env → cwd. Global server with empty roots falls through to cwd and can search the wrong tree silently.
- Alora template `tools/verify-stargate.ps1` already resolves primary + companions from `repos.json` + remaps — ideal writer for the pointer.

### Assumptions

- VS Code host + Claude Code extension are the primary clients (ADR-0023). Cursor is nice-to-have only if cheap.
- One active pointer per machine (last activate wins). No HTTP daemon / session multiplex in v1.
- Pointer is derived data (not a second registry). `repos.json` + remaps remain SoT for the epic layout.

### Decision drivers

- KISS: one JSON pointer under the user profile; extend existing resolve path; no new MCP tools.
- Loud failure over empty/wrong search.
- Template verify remains the pipeline gate (`-Quiet` exit codes unchanged).

## Decision

1. **Global execution:** Prefer user-profile/global `stargate-sdd` without pinning `STARGATE_WORKSPACE_ROOT` / sticky `EXTRA_ROOTS` on that entry (ADR-0018; VS Code/Cursor `--global`). Claude Code has no StarGate global file path — project ticket `.mcp.json` remains valid. Optional sticky `STARGATE_CODE_PROFILE=alora` on the global entry remains allowed.
2. **Active context file:** Machine-local `%USERPROFILE%\.stargate\active-context.json` (Unix: `$HOME/.stargate/active-context.json`). Override path via `STARGATE_ACTIVE_CONTEXT` (tests/ops). Payload minimum:
   - `epicRoot`, `primaryRoot`, `extraRoots[]`, `codeProfile`, `activatedAt`
   - optional `source`, `hash`
3. **Writers:** Template `verify-stargate.ps1` writes after successful resolve of primary+companions (including `-Quiet`). CLI `stargate-sdd use` (alias `activate`) for dogfood / `-Activate` path. StarGate owns the read/write helpers and schema.
4. **Resolution order (extends ADR-0016):**
   1. MCP `roots/list` (when non-empty; sticky env extras + **active-context primary/extras merge**)
   2. Tool args (`workspaceRoot` / `extraRoots` / explicit repos; same active-context merge)
   3. Env (`STARGATE_WORKSPACE_ROOT` + `STARGATE_EXTRA_ROOTS`)
   4. **Active context** (`primaryRoot` + `extraRoots`, primary-first — not alphabetically reordered)
   5. `cwd` — **CLI only**. MCP tools with `requireActiveContextOrRoots` **must not** silently use cwd: throw structured `no_active_context`.
5. **Multi-active v1:** Single pointer per machine; last write wins. Document concurrent-IDE limitation (switching epics without re-verify races).
6. **Observability:** `stargate_status` / CLI `status` may include a lean `activeContext` summary when the file is present (no schema break for consumers that ignore unknown fields).
7. **Clients:** VS Code + Claude Code first. Cursor only if the same file path works with zero extra install surface.

## Multi-active realism (v1)

| Scenario | Behavior |
|----------|----------|
| One IDE, one epic | verify / `use` once at pipeline start → map sticks |
| Switch epic | re-run verify / `use` on the new epic (last wins) |
| Two IDEs, two epics | **unsupported** — shared pointer; last activate wins; searches can cross-talk |
| Fix later (out of scope) | per-session multiplex / HTTP broker — **REJECT for v1** |

## Non-goals

- FS watcher / reindex policy (ADR-0040 — do not reopen)
- messIA / `stargate_answer` / embeddings / semantic modes
- New MCP tools or Codegraph aliases
- HTTP daemon, pm2, or multi-session context multiplex
- Replacing `repos.json` with the pointer as SoT
- Changing project-scoped `.mcp.json` pinning for operators who still want sticky env (still valid)

## Phases

- [x] Phase 1 — **ADR + domain helpers:** active-context path/read/write; extend `resolveIndexUnitRoots` with `active_context` tier; unit tests for read + precedence + loud fail.
- [x] Phase 2 — **MCP + CLI + status:** wire `resolveToolRoots` / MCP `requireActiveContextOrRoots`; `stargate-sdd use`/`activate`; status summary when cheap.
- [x] Phase 3 — **Template verify:** `verify-stargate.ps1` (+ `/cmd-verify-stargate`) writes context after primary+companions resolve; `-Activate` supported; `-Quiet` exit codes unchanged.
- [x] Phase 4 — **Docs closeout:** install/smoke + template docs; MCP-roots↔active-context merge; Archive closeout authorized.

## Exit criteria

- [x] Active context file schema + helpers with injectable path for tests.
- [x] Resolution precedence: mcp → tool → env → active_context → cwd; MCP refuses silent cwd (`no_active_context`).
- [x] CLI `use`/`activate` can write and show the pointer.
- [x] Template verify writes the pointer after resolve (Quiet-safe).
- [x] Focused unit tests green; no new MCP tools; no watcher/messIA scope creep.
- [x] Install/smoke + template docs cover global/activate / pointer / `no_active_context` / last-wins.
- [x] Formal closeout: Status Implemented + Archive.

## Pending decisions and gaps

### Core pending

- (none — closed)

### Open questions

- Should interactive/`--yes` setup default to `--global` without writing project `.mcp.json`? — deferred; project pin remains valid; interactive prompt documents prefer-global hint.
- Apply `codeProfile` from active context into live config when env profile is unset? — optional; sticky global `STARGATE_CODE_PROFILE` is enough for v1.

### Nice-to-have

- Cursor user MCP entry using the same pointer (no extra writer) — works when path is shared.
- Claude Code native global registration path (StarGate currently returns null for global Claude Code).

## Next-session prompt

1. **Starting state:** ADR-0041 Implemented/Archived. Active context + loud fail + template verify writer shipped.
2. **Session objective:** Optional VS Code global + activate smoke; otherwise backlog only with explicit OK.
3. **Core pending:** none. **Open questions:** setup default global. **Nice-to-have:** Claude Code global path; apply codeProfile from pointer.
4. **Exit criteria:** N/A (closed).
