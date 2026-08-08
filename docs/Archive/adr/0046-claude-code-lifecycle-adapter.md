# ADR-0046 — Claude Code lifecycle adapter (O1–O3)

**Status:** Implemented  
**Date:** 2026-08-07  
**Architect:** NOW — improves operator DX / roots correctness / observability for the primary Claude Code path without an LLM retrieval path; host-specific hooks stay outside core ranking.  
**Related:** [ADR-0023](./0023-operator-client-claude-code-docs-hygiene.md) (Claude Code first), [ADR-0041](./0041-global-mcp-active-workspace-context.md) (active-context / `use`), [ADR-0006](./0006-telemetry-sqlite-sink.md) (telemetry.sqlite), [ADR-0021](./0021-search-telemetry-reports.md) (report search).  
**Research (archived):** [`../20260807-claude-code-hooks-opportunity-research.md`](../20260807-claude-code-hooks-opportunity-research.md) (O4–O12 + rejects — not product-cut scope).  
**Guide:** [`../../guides/claude-code-hooks.md`](../../guides/claude-code-hooks.md) · Adapter: [`../../../adapters/claude-code/`](../../../adapters/claude-code/)

## Objective

Ship a **thin Claude Code adapter** (hooks + example settings + scripts) that calls existing StarGate CLI for:

| ID | Capability |
|----|------------|
| **O1** | SessionStart lean briefing (`≤~500` chars `additionalContext`) |
| **O2** | Cwd/Directory coach for `stargate-sdd use` (suggest first; auto-write only opt-in) |
| **O3** | Async PostToolUse telemetry correlation for `mcp__stargate-sdd__.*` (no prompt/transcript persistence) |

Core MCP + lexical/graph ranking stay **host-agnostic**. No new MCP tools. No Agent SDK / Claude runtime dependency in `src/` core.

## Context

### Evidence

- Primary operator client is VS Code host + Claude Code (ADR-0023). Hooks run outside the model context window unless they inject `additionalContext` / `systemMessage`.
- MCP server key is `stargate-sdd`; Claude tool names are `mcp__stargate-sdd__<tool>`.
- Active workspace map already lives in `%USERPROFILE%\.stargate\active-context.json` with CLI `stargate-sdd use` (ADR-0041).
- Workspace telemetry already uses `.StarGate-SDD/telemetry.sqlite`.
- VS Code status extension deliberately does **not** claim MCP is running inside Claude Code.

### Assumptions

- Operators can merge example hooks into user or project Claude `settings.json`.
- `stargate-sdd` / `node <checkout>/dist/adapters/cli/main.js` is resolvable (scripts probe `STARGATE_SDD_HOME` and common paths).
- Claude Code supports `SessionStart`, `CwdChanged`, `DirectoryAdded`, and async `PostToolUse` matchers.

### Decision drivers

- KISS: adapter scripts + small CLI flags; reuse status / use / telemetry.
- Never contaminate lexical ranking or search with session/transcript.
- Privacy: no full transcripts; truncate/hash query-like tool inputs.

## Decision

1. **Ownership:** `adapters/claude-code/` (hooks scripts, example settings, README). Live install guide under `docs/guides/claude-code-hooks.md`.
2. **Boundary:** Scripts call CLI only. Pure helpers in `src/application/` (`lean-briefing`, `active-context-coach`, `hook-telemetry`) — **no** Claude SDK import in `src/`.
3. **O1 SessionStart:** `status --brief` (+ optional coach hint); JSON `hookSpecificOutput.additionalContext` capped ~500 chars.
4. **O2 Cwd/Directory coach:** `use --coach`; `systemMessage` with suggested command; auto-write only via `STARGATE_HOOKS_AUTO_USE=1` → hook passes `--auto`.
5. **O3 PostToolUse telemetry:** Async matcher `mcp__stargate-sdd__.*`; `report hook --stdin` → sanitized `mcp_tool` event.
6. **Non-goals:** O4–O12 (research archive). No new MCP tools. No reopen of `stargate_answer` / embeddings / messIA.

## Non-goals

- Failure-hint PostToolUse coaching (O4)
- Official Claude Code plugin packaging (O5)
- PreToolUse deny policies (O6)
- Worktree lifecycle hooks (O7)
- Agent SDK QA harness (O8)
- Auto-search / transcript index / prompt rerank / answer reopen (O9–O12 — REJECT for product cut)
- New MCP tools; Codegraph aliases; skills-graph dependency

## Phases

- [x] Phase 1 — ADR + research archive (O4–O12) + pending index
- [x] Phase 2 — CLI helpers: `status --brief`, `use --coach` [`--auto`], `report hook`; unit tests
- [x] Phase 3 — `adapters/claude-code/` scripts + `settings.hooks.example.json` + guide
- [x] Phase 4 — Closeout: tests green; ADR Implemented → Archive; CONTINUITY + adr README

## Exit criteria

- [x] One coherent ADR for O1–O3; research note archived for O4–O12
- [x] Adapter installs via documented settings merge; scripts call CLI only
- [x] Briefing ≤~500 chars; coach suggests before auto-write; hook telemetry sanitized
- [x] Unit tests for briefing cap, coach detection, hook payload sanitize (`claude-code-adapter.test.ts`)
- [x] No new MCP tools; no Claude SDK in `src/`; messIA/answer/embeddings stay DEFER
- [x] Formal closeout: Status Implemented + Archive

## Pending decisions and gaps

### Core pending

- (none — closed)

### Open questions

- Persist SessionStart+coach combine as always-on — shipped (brief may append activate hint when room allows).

### Nice-to-have

- Install helper that merges hooks into `~/.claude/settings.json` without hand-edit
- Plugin packaging (O5) if dogfood proves sticky

## Next-session prompt

1. **Starting state:** ADR-0046 Implemented/Archived. `npm test` 431 green. Adapter ready for Claude dogfood.
2. **Session objective:** Operator merge of `settings.hooks.example.json` + SessionStart / cwd / MCP tool smoke; otherwise backlog only with explicit OK.
3. **Core pending:** none. **Open questions:** none. **Nice-to-have:** settings merge helper; O5 plugin.
4. **Exit criteria:** N/A (closed).
