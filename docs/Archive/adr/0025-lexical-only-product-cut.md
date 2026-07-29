# ADR-0025 — Lexical-only product cut (hide answer, freeze messIA/semantic)

**Status:** Implemented  
**Date:** 2026-07-29  
**Architect:** NOW — ship an internal productive cut: lexical retrieval + graph neighbors; remove operator noise from messIA / semantic / answer without deleting deferred code paths.

## Objective

Freeze the **operator MCP contract** for the internal productive release:

1. MCP search `mode` exposes **lexical only** (no `semantic` / `hybrid` in schema).
2. **`stargate_answer` is unlisted** from MCP `tools/list` (handler may remain for future re-enable; not operator-facing).
3. Document messIA / Ollama embeddings / QueryNormalizer / answer as **DEFER** for this cut — do not invest or smoke them.
4. Keep StarGate tool names and capabilities; do not add codegraph aliases.

Execute **before** ADR-0026 so graph work is measured on a quiet lexical surface.

## Context

- Beta exit items 1–5 and ADR-0024 lean MCP smoke are **PASS** (VS Code + Claude Code).
- Org decision (2026-07-29): defer messIA linkage; ship productive **lexical + graph**; validate graph quality on **alora-plus** (epics later); self-dogfood = MCP regression smoke only.
- Future SDD template (ALORA) today routes structural discovery via Codegraph; StarGate will replace that **later** via agent/template refactor — **not** by renaming StarGate tools to `codegraph_*` or deprecating StarGate APIs for strict 1:1 compatibility.
- Codegraph is a **usage context** (jobs: where-is, callers, how-does-X), not an API to clone.

## Decision

| Area | Decision |
|------|----------|
| MCP `stargate_search` / answer `mode` enum | **Lexical only** in Zod + `tools/list` schema. Internally force `lexical` if any legacy caller still sends other values (no semantic/hybrid branch from MCP). |
| `stargate_answer` | **Omit from `tools/list`**. Keep application/handler code; optional env/flag to re-list is **nice-to-have**, not required. |
| Embeddings / hybrid / Ollama / messIA | **Leave wired in code**; no new features; docs/north-star say out of this product cut. |
| Operator tool count | **Six** listed tools: discover, index, search, grep, neighbors, status. |
| Naming | StarGate `stargate_*` only — no codegraph aliases. |
| Docs / agents | Update north-star, CONTINUITY, guides that still say “seven tools” / “prefer hybrid” for this cut. |

## Non-goals

- Deleting answer / embedding / QueryNormalizer source files.
- Implementing explore-lite, impact multi-hop, or template ALORA swap (later ADRs / agent refactors).
- npm publish.
- Changing lean/`detail` behavior (ADR-0024 stays).
- CLI full parity with MCP mode enum (CLI may still accept legacy modes but must not advertise semantic as product).
- Dual-running StarGate + Codegraph inside the ALORA template in this ADR.

## Phases

- [x] **Phase 0 — Inventory + tests baseline**  
  List MCP schema sites for `mode` / `stargate_answer`; note unit/integration tests that assume seven tools or semantic/hybrid enums.  
  **Verify:** `npm test` green before edits; short inventory note in this ADR Pending or Phase 0 checklist comment.  
  **Inventory (2026-07-29):** `src/adapters/mcp/server.ts` — SearchArgs + tools/list mode enum `lexical|semantic|hybrid`; `stargate_answer` in tools array + CallTool case. Tests: `test/unit/mcp-tools.test.ts` (seven tools + hybrid enums); `scripts/pack-smoke.mjs` requires `stargate_answer`. Docs (Phase 2): README, zero-to-operator-test, publish-npm, north-star “seven tools”. Baseline: `npm test` **220/220 PASS**.

- [x] **Phase 1 — MCP lexical-only + unlist answer**  
  Update `src/adapters/mcp/server.ts` (and any shared tool descriptors): search mode enum = `lexical` only (or omit `mode` and hardcode lexical in execute); remove `stargate_answer` from the tools array returned by `ListToolsRequestSchema`; keep `tools/call` handler or return a clear “tool not available in this product cut” if invoked by name.  
  **Verify:** focused MCP/unit tests; `tools/list` has exactly six `stargate_*` tools; search schema has no semantic/hybrid; `npm test` green.  
  **Done:** mode enum lexical-only in tools/list; execute forces `lexical`; answer unlisted; `tools/call` returns explicit product-cut error; tests + pack-smoke updated; `npm test` 220/220 PASS.

- [x] **Phase 2 — Docs + agent governance**  
  Align `.agents/skills/north-star/SKILL.md`, `.cursor/rules/north-star.mdc`, `.cursor/rules/stargate-core.mdc`, `AGENTS.md`, `docs/CONTINUITY.md`, and operator guide mentions of seven tools / answer as beta exit. State product cut clearly.  
  **Verify:** no live doc claims answer/semantic required for productive use; north-star decision filter points at lexical + graph NOW (ADR-0026).  
  **Done:** README, docs/README, zero-to-operator-test, publish-npm, north-star skill (“six tools”); stargate-core / AGENTS / north-star.mdc already product-cut aligned.

- [x] **Phase 3 — Operator smoke (VS Code + Claude Code)**  
  Reload MCP; confirm six tools; `stargate_search` lexical works; answer not listed. Self-dogfood on StarGate-SDD only (no alora graph claims).  
  **Verify:** human or agent evidence table in next-session / CONTINUITY; no Ollama required.  
  **Agent smoke (2026-07-29):** built `dist` stdio `tools/list` → exactly 6 tools; `stargate_answer` absent; search mode enum `["lexical"]`; `stargate_search` text lexical PASS; `tools/call stargate_answer` → explicit product-cut error. Ollama not required. **Manual:** reload VS Code / Claude Code / Cursor MCP so the host process picks up the new build.

## Exit criteria

1. MCP `tools/list` exposes **six** tools; `stargate_answer` absent from the list.
2. Search tool schema does not advertise `semantic` or `hybrid`; MCP path always lexical.
3. `npm test` green; ADR-0024 lean behavior unchanged.
4. North-star / CONTINUITY describe **lexical + graph product cut**; messIA/answer/embeddings DEFER.
5. Ready to execute ADR-0026 without operator confusion about modes/answer.

## Pending decisions and gaps

### Core pending

- (none — Phases 0–3 complete)

### Open questions

- None blocking intake (org decisions recorded 2026-07-29).

### Nice-to-have

- `STARGATE_MCP_ENABLE_ANSWER=1` to re-list answer for lab sessions.
- CLI help text scrub for semantic/answer.
- Suppress embedding queue drain noise in `status` when providers down (separate DEFER; do not expand this ADR).

**Resolved during execute:** `tools/call` for `stargate_answer` returns an explicit product-cut error (handler does not invoke messIA).

## Next-session prompt

1. **Starting state** — ADR-0025 Pending; ADR-0026 Pending (do not start 0026 until 0025 exit criteria met). ADR-0024 Implemented. Beta 1–5 PASS. `npm test` expected green.
2. **Session objective** — EXECUTE ADR-0025 via **adr-orchestrator** (Phases 0→3). Product cut only; no alora graph work.
3. **Core pending** / **Open questions** / **Nice-to-have** — see sections above.
4. **Exit criteria** — six MCP tools listed; lexical-only schema; docs/agents aligned; smoke PASS; then hand off to ADR-0026.
