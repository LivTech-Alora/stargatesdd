# ADR-0028 — Explore-lite / multi-hop impact on neighbors

**Status:** Pending  
**Date:** 2026-07-30  
**Architect: NOW — user prioritized after ADR-0027 outbound `target_id`s; improves lexical+graph product cut without LLM/messIA.**

## Objective

Let operators walk **multi-hop** code-graph neighbors (explore-lite / light impact) from a seed artifact, reusing the existing `stargate_neighbors` MCP tool — no new tool name, no Codegraph aliases.

## Context

- ADR-0026 delivered direct neighbors (`out` / `in` / `both`) on alora-plus edges.
- ADR-0027 repaired unambiguous edge `target_id`s so outbound hops can chain by id.
- Job map ([`docs/design/codegraph-jobs-to-stargate.md`](../design/codegraph-jobs-to-stargate.md)) still lists explore multi-hop and impact/blast-radius as deferred compose-follow-ons.
- Product cut remains lexical + graph; answer / embeddings / messIA stay DEFER.

## Decision

1. **Extend `stargate_neighbors`** with an optional hop budget (working name: `hops`, default **1** = today’s single-edge behavior). Cap hard (e.g. max 3) and share/respect `limit` / `relation` / `direction`.
2. **Traversal:** BFS (or equivalent) over resolved `target_id` edges; skip cycles; prefer id-resolved edges (0027); document dangling-name fallback behavior if kept for hop 1 only.
3. **Payload:** lean neighbor list with enough fields to show hop distance (e.g. `hop` or path depth) without dumping full graphs; honor ADR-0024 lean/full.
4. **No new MCP tool** in this ADR. Impact = multi-hop `direction: "in"` (callers / dependents); explore-lite = multi-hop `out` or `both` from a search seed.
5. **Validation target:** alora-plus (`STARGATE_CODE_PROFILE=alora`). Smoke seeds: `OAExportE` outbound hops; `IDocumentTypeService` inbound hops.

## Non-goals

- New MCP tool or Codegraph 1:1 aliases  
- `stargate_answer` / messIA / embeddings / semantic search  
- Unlimited blast-radius / whole-repo fan-out  
- Fixing dogfood G2 (type-as-`method`) or G3 (interface ranking bury) — separate approval  
- ALORA template Codegraph swap  

## Phases

- [ ] Phase 1 — Contract: `hops` (or agreed name) on neighbors MCP + domain API; defaults preserve hop=1; unit tests for schema/defaults  
- [ ] Phase 2 — Implement bounded multi-hop traversal + lean `hop` field; unit tests (fixture graph)  
- [ ] Phase 3 — alora-plus smoke (VS Code + Claude Code preferred): ≥1 outbound and ≥1 inbound multi-hop with resolved ids  
- [ ] Phase 4 — Live docs (`CONTINUITY`, job map, operator guide row) + `npm test` green  

## Exit criteria

- `hops=1` (default) bit-identical to current neighbors behavior for existing tests  
- `hops>1` returns bounded multi-hop results with hop distance; hard cap enforced  
- No new listed MCP tool; six-tool surface unchanged  
- alora-plus smoke recorded; `npm test` green  
- ADR moved to Archive on close  

## Pending decisions and gaps

### Core pending

- Exact parameter name (`hops` vs `depth` vs `maxHops`) and hard cap value  
- Whether dangling `target_name` edges participate beyond hop 1  

### Open questions

- Should `direction: "both"` multi-hop expand both sides per hop or run two BFS passes?  

### Nice-to-have

- Optional `relation` filter applied per hop  
- CLI mirror flag for neighbors (if CLI exposes neighbors today)  

## Next-session prompt

1. **Starting state** — ADR-0028 Pending. Product cut 0025–0027 Implemented. Status lexical-only + lock hint shipped. Dogfood G2/G3 logged open (no fix). `npm test` green on develop (+ status commit).  
2. **Session objective** — Execute ADR-0028 Phase 1 (contract) unless user reprioritizes G2/G3.  
3. **Core pending** / **Open questions** / **Nice-to-have** — see above; G2/G3 separate.  
4. **Exit criteria** — Phase 1 contract + tests; or explicit defer of 0028.  
