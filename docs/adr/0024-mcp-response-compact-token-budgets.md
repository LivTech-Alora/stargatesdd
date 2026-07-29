# ADR-0024 — MCP response compact / token budgets

**Status:** Pending  
**Date:** 2026-07-29  
**Architect:** NOW — Beta exit items 1–5 are done; token-first lean MCP payloads are the next operator win without LLM / embeddings scope. Extends the existing seven tools only.

## Objective

Cut default MCP retrieval payload size (search / grep / neighbors / status) so agents spend fewer tokens on tool results while keeping ranking quality and pagination intact.

## Context

- Mission is **token-first local retrieval**. Beta validated lexical search; payloads were not yet budgeted.
- MCP adapter returns `JSON.stringify(structured, null, 2)` for every tool (`src/adapters/mcp/server.ts`). Pretty-print roughly doubles wire size vs compact JSON.
- Telemetry already records `resultBytes` on `mcp_tool` events — useful for before/after measurement; no budget enforcement exists.
- `RankedHit` may carry `snippet` and optional `metadata`. Text hits include snippets; code hits are often lean (path/name/type) but still return full response envelope fields (`originalQuery`, hybrid flags, etc.).
- Backlog item in `docs/CONTINUITY.md` / north-star: “Response compact / token budgets.”
- npm publish (ADR-0017 Phase 2) remains blocked on registry auth — out of this ADR.

## Decision

1. **Default MCP responses are lean** for retrieval tools (`stargate_search`, `stargate_grep`, `stargate_neighbors`; optionally trim noisy fields on `stargate_status` / `stargate_discover` where safe).
2. Introduce a single optional request flag on retrieval tools, e.g. `detail: "lean" | "full"` (default **`lean`**), or equivalent — **no new MCP tool**.
3. Enforce hard caps in the MCP (or shared) serialization path:
   - snippet max chars (truncate with ellipsis; preserve match context when possible)
   - omit empty optional fields
   - strip or shrink `metadata` in lean mode
   - emit **minified** JSON in MCP `content[].text` (structuredContent may stay object; do not pretty-print by default)
4. Keep domain `SearchResponse` / `RankedHit` contracts source-of-truth; compacting is an **adapter (or thin mapper) concern**, not a second ranking stack.
5. Measure with existing `resultBytes` telemetry (+ focused unit tests on mapper size / field sets).

## Non-goals

- New MCP tools or parallel search APIs
- LLM / `stargate_answer` context budgets (DEFER — answer path already builds a short context string; do not expand answer for Beta)
- QueryNormalizer / embeddings / hybrid ranking changes
- Changing default `limit` semantics or pagination contract
- npm publish / distribution work
- Silent cross-repo search (`search_global`)
- Cosmetic-only doc rewrites

## Phases

- [ ] **Phase 0 — Baseline** — Sample `resultBytes` for search (text+code), grep, status on StarGate-SDD; document typical sizes and fattest fields in this ADR (Pending notes). Verification: numbers recorded; no code change required.
- [ ] **Phase 1 — Lean mapper** — Shared helper maps tool results → lean DTO (omit empties, cap snippets, drop lean-unsafe metadata). Wire MCP `content` to minified JSON; default lean. Verification: unit tests for mapper; `npm test` green.
- [ ] **Phase 2 — Opt-in full detail** — Add `detail` (or agreed name) to search/grep/neighbors schemas; `full` preserves today’s field richness (still minified JSON unless tests need readable dumps). Verification: schema + tests for lean vs full; existing goldens / search tests unchanged in ranking.
- [ ] **Phase 3 — Docs + handoff** — Operator note in README / CONTINUITY MCP contract table; refresh next-session prompt. Verification: live docs mention default lean + `detail=full` escape hatch.

## Exit criteria

1. Default MCP retrieval payloads are lean (snippet caps + omitted empties + minified `content` JSON).
2. Callers can request `detail: "full"` (or agreed name) without a new tool.
3. Unit tests cover mapper field sets and snippet truncation; `npm test` green.
4. Phase 0 baseline vs post-change `resultBytes` shows a clear reduction on representative search/grep calls (record ratio or absolute bytes in ADR pending notes).
5. No LLM / embeddings / answer-scope creep; seven-tool surface unchanged.

## Pending decisions and gaps

### Core pending

- Exact flag name: `detail: lean|full` vs `compact: boolean` (prefer `detail` for forward clarity).
- Snippet cap default (proposal: **240** chars for text/grep; code snippets if present same cap).
- Whether `stargate_status` / `stargate_discover` / `stargate_index` get the same mapper or only retrieval tools in Phases 1–2 (recommend retrieval-first; status trim as nice-to-have).

### Open questions

- Should `structuredContent` stay full object while `content[].text` is lean, or both lean? (Proposal: **both lean** when default; clients that need full use `detail=full`.)
- Keep pretty-print behind env `STARGATE_MCP_PRETTY=1` for human debugging?

### Nice-to-have

- MCP smoke script asserting max `resultBytes` under a budget
- `usage.approxChars` / `usage.resultBytes` on search responses for agent-visible budgets
- Apply same mapper to CLI JSON stdout (optional consistency)

## Next-session prompt

1. **Starting state** — ADR-0024 Pending under `docs/adr/`. Beta 1–5 done. Branch `develop`. Local mcp.json leftovers uncommitted — leave alone. npm publish still blocked without auth.
2. **Session objective** — Execute Phase 0 (baseline bytes) then Phase 1 (lean mapper + minified MCP content).
3. **Core pending** / **Open questions** / **Nice-to-have** — flag name + snippet cap; structuredContent lean vs dual; status/discover trim; pretty env; smoke budget.
4. **Exit criteria** — Phase 0 numbers in ADR; Phase 1 mapper + tests green; no LLM scope.
