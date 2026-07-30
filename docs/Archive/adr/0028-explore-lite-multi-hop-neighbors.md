# ADR-0028 — Explore-lite / multi-hop impact on neighbors

**Status:** Implemented  
**Date:** 2026-07-30  
**Architect: NOW — user prioritized after ADR-0027 outbound `target_id`s; improves lexical+graph product cut without LLM/messIA.**

## Objective

Let operators walk **multi-hop** code-graph neighbors (explore-lite / light impact) from a seed artifact, reusing the existing `stargate_neighbors` MCP tool — no new tool name, no Codegraph aliases.

## Context

- ADR-0026 delivered direct neighbors (`out` / `in` / `both`) on alora-plus edges.
- ADR-0027 repaired unambiguous edge `target_id`s so outbound hops can chain by id.
- Job map ([`docs/design/codegraph-jobs-to-stargate.md`](../../design/codegraph-jobs-to-stargate.md)) listed explore multi-hop and impact as follow-ons.
- Product cut remains lexical + graph; answer / embeddings / messIA stay DEFER.

## Decision

1. **Extend `stargate_neighbors`** with optional `hops` (default **1**, hard max **3**). Share `limit` / `relation` / `direction`.
2. **Traversal:** BFS over **resolved neighbor ids** only for expansion; skip cycles. Hop 1 keeps existing dangling-name inbound fallback; dangling edges are not expansion seeds.
3. **Payload:** optional `hop` on each hit when `hops > 1` (omitted for default hop=1 — bit-compatible). Lean path includes `hop` (ADR-0024).
4. **No new MCP tool.** Impact ≈ multi-hop `direction: "in"`; explore-lite ≈ multi-hop `out` / `both`.
5. **`direction: "both"` multi-hop:** two BFS passes (out then in), same split-budget pattern as hop=1.
6. **Validation:** alora-plus. Smoke: `OAExportE` outbound hops=2; `IOasisExporter` inbound hops=2 (resolved ids).

## Non-goals

- New MCP tool or Codegraph 1:1 aliases  
- `stargate_answer` / messIA / embeddings / semantic search  
- Unlimited blast-radius / whole-repo fan-out  
- Fixing dogfood G2 (type-as-`method`) or G3 (interface ranking bury)  
- ALORA template Codegraph swap  

## Phases

- [x] Phase 1 — Contract: `hops` on neighbors MCP + domain API; default 1; Zod max 3; unit tests  
- [x] Phase 2 — Bounded multi-hop BFS + `hop` field; unit tests (fixture A→B→C + dangling)  
- [x] Phase 3 — alora-plus smoke: outbound `OAExportE` hops=2 (hop2≥1 with ids); inbound `IOasisExporter` hops=2 (hop2≥1 with ids)  
- [x] Phase 4 — Live docs + `npm test` green (261)  

## Exit criteria

- `hops=1` (default) bit-compatible with prior neighbors tests — **met**  
- `hops>1` returns bounded multi-hop with `hop`; hard cap 3 — **met**  
- Six-tool MCP surface unchanged — **met**  
- alora-plus smoke recorded — **met**  
- Archived — **met**  

## Pending decisions and gaps

### Core pending

- None for this ADR  

### Open questions

- Resolved: parameter = `hops`; max = 3; dangling not expanded beyond hop 1; `both` = two BFS passes  

### Nice-to-have

- CLI neighbors command (not in scope)  
- Dogfood G2/G3 ranking/tag fixes (separate)  

## Next-session prompt

1. **Starting state** — ADR-0028 Implemented. Status lexical-only + lock hint + multi-hop neighbors shipped. `npm test` 261 green.  
2. **Session objective** — User pick: G2/G3 fix ADR; more dogfood; or other backlog.  
3. **Core pending** / **Open questions** / **Nice-to-have** — G2/G3; `search_global`; ALORA template swap; LLM DEFER.  
4. **Exit criteria** — Chosen item closed; no answer/embeddings scope creep.  
