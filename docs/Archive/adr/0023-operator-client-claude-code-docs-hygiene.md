# ADR-0023 — Operator client clarity + live docs hygiene

**Status:** Implemented
**Implemented:** 2026-07-29
**Date:** 2026-07-29
**Architect:** NOW — unblocks clear Beta operator story and removes live doc bleed; no LLM/embeddings; no new MCP tools.

## Objective

Clarify the primary operator path as **VS Code host + Claude Code extension** (project `.mcp.json`), scrub live skills-graph *bleed* (keep anti-dependency guardrails), and refresh stale docs/ADR indexes.

## Context

Beta exit item 1 is already green (Claude Code §4.0b human sign-off + VS Code `setup` smoke). Live docs still say ambiguous “VS Code first … Cursor and Claude Code secondary,” which conflates the **host IDE** with the **agent** that calls `stargate_*` and over-weights Cursor / Copilot.

A supplementary Alora guide still teaches skills-graph / `sg-cmd-*` routing vocabulary. `docs/README.md` indexes claim pending ADRs `0015–0017` and Archive `0001–0014` — stale after closed 0015–0022.

## Decision

1. **Operator primary** = **VS Code** as host IDE + **Claude Code extension** (and Claude Code CLI) as the agent that calls `stargate_*`. MCP registration for that path: project [`.mcp.json`](../../../.mcp.json) (`mcpServers`), not the Copilot Agent UI.
2. **Secondary** = Cursor Agent (`.cursor/mcp.json` / `mcpServers`) and VS Code Copilot Agent (`.vscode/mcp.json` / `servers`).
3. Live docs and north-star / CONTINUITY / AGENTS / guides README / zero-to-operator intro / package README operator blurb replace ambiguous “VS Code first … Claude Code secondary” with the clarified stack. Governance SoT stays [`.agents/skills/north-star`](../../../.agents/skills/north-star/SKILL.md) + [`.cursor/rules`](../../../.cursor/rules); do **not** migrate StarGate skills into `.claude/` as SoT (ADR-0018 already avoids blind `.claude/` writes).
4. Live `skills-graph` strings that are **guardrails** (anti-dependency / do-not-read) stay. **Bleed** in supplementary guides is cleaned so StarGate docs do not teach skills-graph / `sg-cmd` routing.
5. Manual human smoke beyond already-passed Beta item 1 is **DEFER** unless a blocker (e.g. `NO_STARGATE_TOOLS`).
6. Stale doc indexes: [`docs/README.md`](../../README.md) — closed through **0023**; Archive policy unchanged (do not scrub Archive).
7. Empty typo folder `docs/pendig-ideas/` — delete if empty of useful content (smallest safe fix).

## Non-goals

- npm publish
- LLM / answer / embeddings investment
- Archive rewrite or skills-graph Archive scrub
- Re-enabling skills-graph MCP
- Cursor-as-primary or migrating skills into `.claude/` as SoT
- New manual operator campaigns
- Product code changes (optional uncommitted `status.specialists` fix left as-is)

## Phases

- [x] Phase 1 — Write this ADR + update `docs/adr/README.md` (pending queue). Verification: file exists; index lists 0023 as Pending.
- [x] Phase 2 — Align live priority wording: CONTINUITY, AGENTS, north-star skill + `.cursor/rules/north-star.mdc` + `stargate-core.mdc`, `docs/guides/README.md`, lead section of `zero-to-operator-test.md`, package `README.md` operator blurb. Verification: wording states VS Code host + Claude Code extension first; Cursor/Copilot secondary.
- [x] Phase 3 — Scrub bleed in `alora-plus-lexical-query-reference.md`; refresh `docs/README.md` layout/links; remove empty `docs/pendig-ideas/` if empty. Verification: no skills-graph/`sg-cmd` teaching in that guide; indexes match closed-through-0022 / pending-0023.
- [x] Phase 4 — Validate: `rg skills-graph` on live paths (exclude Archive) → only KEEP guardrails; `inspect-adrs.js` green. Verification: script JSON ok; grep summary recorded in CONTINUITY handoff.

## Exit criteria

- ADR-0023 pending file + `docs/adr/README.md` updated
- Live docs state primary path as VS Code + Claude Code extension
- Live non-Archive `skills-graph` hits are guardrails only (plus intentional “do not depend” lines)
- Manual tests not reopened unless blocker
- No Archive scrub; English-only artifacts
- `node .cursor/skills/adr-orchestrator/scripts/inspect-adrs.js` succeeds

## Pending decisions and gaps

### Core pending

- None (closed)

### Open questions

- None blocking Beta

### Nice-to-have

- npm publish when registry auth available (ADR-0017 Phase 2)

## Closeout

Moved to Archive 2026-07-29. Live docs point at `Archive/adr/0023-...`. Optional `status.specialists` fix included in the closeout commit.