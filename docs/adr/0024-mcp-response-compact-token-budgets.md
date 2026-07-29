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

- [x] **Phase 0 — Baseline** — Sample `resultBytes` for search (text+code), grep, status on StarGate-SDD; document typical sizes and fattest fields in this ADR (Pending notes). Verification: numbers recorded; no code change required.
- [x] **Phase 1 — Lean mapper** — Shared helper maps tool results → lean DTO (omit empties, cap snippets, drop lean-unsafe metadata). Wire MCP `content` to minified JSON; default lean. Verification: unit tests for mapper; `npm test` green.
- [ ] **Phase 2 — Opt-in full detail** — Add `detail` (or agreed name) to search/grep/neighbors schemas; `full` preserves today’s field richness (still minified JSON unless tests need readable dumps). Verification: schema + tests for lean vs full; existing goldens / search tests unchanged in ranking.
- [ ] **Phase 3 — Docs + handoff** — Operator note in README / CONTINUITY MCP contract table; refresh next-session prompt. Verification: live docs mention default lean + `detail=full` escape hatch.

## Exit criteria

1. Default MCP retrieval payloads are lean (snippet caps + omitted empties + minified `content` JSON).
2. Callers can request `detail: "full"` (or agreed name) without a new tool.
3. Unit tests cover mapper field sets and snippet truncation; `npm test` green.
4. Phase 0 baseline vs post-change `resultBytes` shows a clear reduction on representative search/grep calls (record ratio or absolute bytes in ADR pending notes).
5. No LLM / embeddings / answer-scope creep; seven-tool surface unchanged.

## Pending notes

### Phase 0 baseline (2026-07-29, StarGate-SDD @ `C:\Repo\StarGate-SDD`)

Measured via application use-cases (same objects MCP serializes). Telemetry `resultBytes` uses compact `JSON.stringify(structured)`; MCP `content[].text` historically used pretty-print (`null, 2`).

| Call | Hits | Compact bytes (telemetry) | Pretty bytes (MCP content today) | Fattest fields |
|------|------|---------------------------|----------------------------------|----------------|
| `stargate_search` text `token-first local retrieval` limit=10 | 10 | **5827** | **6790** | `results` 5589; snippets 230–338 chars; envelope duplicates `query`/`originalQuery`; empty `translatedQuery` present |
| `stargate_search` code `RankedHit` limit=10 | 10 | **2449** | **3332** | `results` 2247; no snippets; per-hit `repoPath` + `matchedBy`/`rankChannel` |
| `stargate_grep` `resultBytes` limit=10 | 1 | **716** | **849** | `results` 595; snippet **346** chars |
| `stargate_status` | 1 repo | **751** | **1092** | `repos` 492 (indexJob + embeddingQueue); providers errors |
| `stargate_neighbors` (sample artifact, 0 edges) | 0 | **26** | **35** | envelope only |

**Wire tax:** pretty-print adds ~15–35% on these samples (text +963 B, code +883 B). **Snippet tax:** text/grep snippets often exceed 240 chars. No hit `metadata` in these samples; lean still drops `metadata` when present.

### Phase 1 after (same queries, lean + minified)

| Call | Before pretty | After lean minified | vs pretty | vs compact |
|------|---------------|---------------------|-----------|------------|
| search text | 6790 | **5338** | 0.79× (−1452 B) | 0.92× |
| search code | 3332 | **2421** | 0.73× (−911 B) | 0.99× |
| grep | 849 | **604** | 0.71× (−245 B) | 0.84× |

Code: `src/adapters/mcp/lean-response.ts` + wire in `server.ts`. Tests: `test/unit/lean-response.test.ts`. Doctor test hermetic `homedir` fix (env leak unrelated to lean).

### Phase 1 implementation decisions (locked)

- Flag name: **`detail: "lean" | "full"`** (Phase 2 wires schema; Phase 1 = always lean for search/grep/neighbors).
- Snippet cap: **240** chars (+ ellipsis).
- Both `structuredContent` and `content[].text` lean; MCP `content` **minified** JSON (all tools).
- Status/discover/index trim → nice-to-have (not Phase 1).

## Pending decisions and gaps

### Core pending

- Phase 2: wire `detail` on search/grep/neighbors schemas; `full` preserves pre-lean field richness (still minified JSON).
- Phase 3: operator docs (README / CONTINUITY MCP table).

### Open questions

- Keep pretty-print behind env `STARGATE_MCP_PRETTY=1` for human debugging? (nice-to-have)

### Nice-to-have

- Status/discover/index lean trim
- MCP smoke script asserting max `resultBytes` under a budget
- `usage.approxChars` / `usage.resultBytes` on search responses for agent-visible budgets
- Apply same mapper to CLI JSON stdout (optional consistency)

## Next-session prompt

1. **Starting state** — ADR-0024 Pending; Phases 0–1 `[x]`. Lean mapper live (search/grep/neighbors always lean; all tools minified `content`). `npm test` 218 green. Branch `develop`. Local mcp.json leftovers uncommitted — leave alone. npm publish still blocked without auth. Restart MCP client to pick up built `dist/` if still on pre-lean server.
2. **Session objective** — Execute Phase 2 (`detail: lean|full` on search/grep/neighbors; default lean) then Phase 3 docs, or close ADR if product stops at always-lean.
3. **Core pending** / **Open questions** / **Nice-to-have** — `detail` schema + lean vs full tests; README/CONTINUITY note; pretty env; status trim; smoke budget.
4. **Exit criteria** — Phase 2 schema + tests; Phase 3 docs mention default lean + `detail=full`; seven-tool surface unchanged; no LLM scope.
