# ADR-0051 — Opt-in Claude Code hooks wiring in setup

**Status:** Implemented  
**Date:** 2026-08-12  
**Architect:** NOW — operator UX for primary Claude Code path; no new MCP tools; no HTML UI; messIA / answer / embeddings DEFER.  
**Follow-on:** [ADR-0046](./0046-claude-code-lifecycle-adapter.md) (O1–O3 adapter). O4–O12 remain out of scope.  
**Guide:** [`../../guides/claude-code-hooks.md`](../../guides/claude-code-hooks.md)

## Objective

Wire **opt-in** Claude Code lifecycle hooks into `stargate-sdd setup` when clients include `claude-code`, and ship investigation fixes (hardcoded paths, failure `ok`, dual-writer docs, SessionStart latency, env-expand doc clarity).

## Context

- ADR-0046 shipped hook scripts + manual merge of `settings.hooks.example.json`. Operators still hand-edit `~/.claude/settings.json`.
- Investigation: hooks land `mcp_tool` telemetry in the Claude **cwd** (epic) DB — the Environment panel’s home — fixing “0 retrieval events” when MCP wrote only under primary (`alora-plus`). Hooks ≠ MCP.
- P0: remove machine-local absolutes from `lib.mjs`; ensure `PostToolUseFailure` records `ok: false`; document dual-writer.
- P1: clarify Claude expands `${CLAUDE_PROJECT_DIR}` / `${CLAUDE_PLUGIN_ROOT}` / `${CLAUDE_PLUGIN_DATA}` only; reduce SessionStart dual-spawn cost.

## Decision

1. **Setup prompt** (interactive, clients include `claude-code`): `Install Claude Code lifecycle hooks? [Y/n]` default **Y**.
2. **Flags:** `--hooks` / `--no-hooks`. `--yes` / bootstrap: hooks **off** unless `--hooks`.
3. **Merge:** idempotent upsert into **user** `~/.claude/settings.json` only (project `.claude/settings.json` = advanced / manual). Never replace the whole file; upsert StarGate hook entries only (identify by `adapters/claude-code/scripts/` in `command`).
4. **Paths:** resolve checkout via `STARGATE_SDD_HOME` / `--source` / `resolveLocalPackageRoot()`; write absolute `node "…/adapters/claude-code/scripts/….mjs"` commands. No `C:/Repo/StarGate-SDD` hardcodes in adapter `lib.mjs`.
5. **Auto-use:** do **not** turn on `STARGATE_HOOKS_AUTO_USE` by default.
6. **SessionStart:** single CLI `status --brief --with-coach` with aggressive timeout (≤5s); briefing still ≤500 chars.
7. **Telemetry ok:** derive `ok: false` when `hook_event_name === 'PostToolUseFailure'` (script + `report hook`).

## Non-goals

- New MCP tools / Codegraph aliases
- HTML UI / marketplace
- `STARGATE_HOOKS_AUTO_USE` default on
- O4–O12 hook follow-ons
- Plugin packaging as primary install (doc-only mention of `${CLAUDE_PLUGIN_ROOT}`)
- messIA / answer / embeddings

## Phases

- [x] Phase 1 — ADR + hooks merge module + setup/bootstrap flags/prompt
- [x] Phase 2 — P0/P1 adapter + CLI + docs (paths, ok-from-failure, dual-writer, env expand, SessionStart)
- [x] Phase 3 — Unit tests (merge idempotency, ok-from-failure, path resolution without StarGate-SDD hardcode)
- [x] Phase 4 — CONTINUITY / install tip; validate; archive

## Exit criteria

- Interactive setup with `claude-code` prompts hooks (default Y); `--hooks` / `--no-hooks` honored; `--yes`/bootstrap off unless `--hooks` — **Met**
- Idempotent merge into `~/.claude/settings.json`; non-StarGate hooks preserved — **Met**
- `lib.mjs` has no `C:/Repo/StarGate-SDD` (or similar machine hardcodes) — **Met**
- Failure events record `ok: false` — **Met**
- Guide documents dual-writer + Claude env expansion rules; install-from-scratch / CONTINUITY tip — **Met**
- SessionStart uses one CLI spawn; briefing ≤500 chars — **Met**
- Focused unit tests green; no new MCP tools — **Met**

## Pending decisions and gaps

### Core pending

- (none)

### Open questions

- (none blocking)

### Nice-to-have (deferred)

- Optional `--hooks-project` for project `.claude/settings.json`
- Plugin-root `${CLAUDE_PLUGIN_ROOT}` as primary path when adapter ships as Claude plugin

## Implementation notes

- Module: `src/adapters/cli/claude-hooks-setup.ts`
- Setup wiring: `--hooks` / `--no-hooks` + `resolveInstallHooks()` in `setup.ts`; bootstrap pass-through
- Adapter: `adapters/claude-code/scripts/{lib,session-start,post-tool-telemetry}.mjs`
- CLI: `status --brief --with-coach`
- Tests: `test/unit/claude-hooks-setup.test.ts` (+ adapter / setup flag coverage)

## Next-session prompt

1. **Starting state:** ADR-0051 Implemented; hooks opt-in in setup; O4–O12 still deferred.
2. **Session objective:** Continue ADR-0048 / ADR-0049 pending tracks, or dogfood setup `--hooks` on a ticket workspace.
3. **Core pending** / **Open questions** / **Nice-to-have:** `--hooks-project`; plugin-root path.
4. **Exit criteria:** N/A (closed).
