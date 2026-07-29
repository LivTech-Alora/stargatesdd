# ADR-0026 — Alora-plus lexical graph relations (neighbors / edges)

**Status:** Pending  
**Date:** 2026-07-29  
**Architect:** NOW — after ADR-0025, harden code graph edges + `stargate_neighbors` on **alora-plus** so StarGate can later replace Codegraph *jobs* (callers / callees / where-is) without cloning Codegraph tool names.

**Depends on:** ADR-0025 (lexical-only product cut) — **Implemented** (archived).

## Objective

Make **lexical code graph** useful on `C:\Repo\alora-plus` (`STARGATE_CODE_PROFILE=alora`):

1. Measure current edge / neighbors quality (outbound vs inbound gap).
2. Improve relation coverage and neighbor queries enough for “before edit” caller/callee style jobs.
3. Keep StarGate APIs (`stargate_search`, `stargate_neighbors`); no Codegraph aliases; no template ALORA swap in this ADR.
4. Use StarGate-SDD self-dogfood only as MCP regression, not as graph quality SoT.

## Context

- Product cut (0025): lexical search + neighbors; messIA/semantic/answer out of operator surface.
- ALORA SDD template today: Codegraph (`explore`, `search`, `callers`, `impact`) for brownfield. Replacement is **future** agent/template refactor when StarGate jobs are good enough.
- Conceptual jobs (not 1:1 tool rename):

| Job (Codegraph context) | StarGate target |
|-------------------------|-----------------|
| where-is / symbol locate | `stargate_search` specialist `code` (+ `grep`) |
| callees / outbound | `stargate_neighbors` (today: `edges.source_id = artifact`) |
| callers / inbound | **gap** — neighbors SQL is outbound-only today |
| how-does-X / explore | **deferred** (compose / explore-lite later ADR) |
| impact / blast multi-hop | **deferred** |

- Existing Alora enrichers already define relations (`calls-action`, `calls-sql`, `depends-on`, `interface-binding`, …) under `src/specialists/code/enrichers/alora/`. Tree-sitter also emits generic `calls` edges for supported languages.
- Evidence: prior alora-plus **lexical search** goldens 18/18; **graph** quality not yet a closed exit item.

## Decision

1. **Primary validation target:** `alora-plus` with `STARGATE_CODE_PROFILE=alora`.  
2. **Self-dogfood:** optional MCP smoke on StarGate-SDD after changes; not the graph KPI.  
3. **Extend `stargate_neighbors`** (same tool) with direction or inbound query support — prefer smallest API (`direction: "out" | "in" | "both"`, default `"out"` for backward compatibility) rather than a new MCP tool.  
4. **Improve edge production** only where measurements show holes (enrichers / parsers / resolve targets) — no speculative multi-hop impact engine.  
5. **No** Codegraph naming, **no** ALORA template `.mcp.json` / pipeline swap, **no** explore-lite in this ADR (nice-to-have / follow-on).  
6. Document a short **job mapping** in live design/guide (StarGate names only) for future template agents.

## Non-goals

- messIA, embeddings, semantic/hybrid, `stargate_answer`.
- Multi-hop impact / explore-lite product tool (follow-on ADR if needed).
- Editing ALORAPLUS-MVC5 template rules/skills/pipeline (future session).
- Database-specialist revival; UI specialist.
- Perfect parity with Codegraph dynamic-dispatch / verbatim file dumps.
- npm publish.

## Phases

- [ ] **Phase 0 — Baseline measure (alora-plus)**  
  Index alora-plus (`profile=alora`). Sample N known symbols (services/controllers); record neighbors outbound counts by relation; confirm inbound gap. Capture edge table counts / top relations.  
  **Verify:** written baseline notes under `tools/search-quality/runs/` or `docs/design/` (English); empty/weak cases listed.

- [ ] **Phase 1 — Neighbors inbound (API + retrieval)**  
  Implement inbound (and optional `both`) on retrieval + MCP `stargate_neighbors` without a new tool. Tests for out/in/both. Preserve lean/`detail` mapping.  
  **Verify:** unit tests; manual MCP on one alora artifact shows callers-style hits when edges exist.

- [ ] **Phase 2 — Edge quality fixes (alora-plus)**  
  Fix highest-impact holes from Phase 0 (missing `calls` / Alora enricher edges, dangling targets, relation filters). Prefer enricher/parser fixes over new subsystems.  
  **Verify:** re-measure vs baseline; at least one documented “before edit” symbol with useful in+out neighbors; `npm test` green; alora lexical goldens not regressed (re-run if code ranking touched).

- [ ] **Phase 3 — Job mapping doc + smoke**  
  Short live doc: Codegraph *jobs* → StarGate tools (no aliases). Operator smoke: search → neighbors in/out on alora-plus via VS Code + Claude Code (or CLI).  
  **Verify:** doc linked from CONTINUITY; smoke evidence; ADR ready to close or list deferred gaps (explore-lite, impact).

## Exit criteria

1. ADR-0025 already Implemented (dependency).
2. `stargate_neighbors` can return **inbound** relations (callers-style) with tests.
3. alora-plus baseline + post-fix measurement shows concrete improvement on listed symbols.
4. No new MCP tool; no Codegraph aliases; lexical-only product cut intact.
5. `npm test` green; follow-on gaps (explore-lite, impact, template swap) explicitly deferred.

## Pending decisions and gaps

### Core pending

- Phase 0–3.
- Exact MCP arg name (`direction` vs `inbound: boolean`) — decide in Phase 1 with smallest diff.

### Open questions

- None blocking intake. Symbol sample list may be chosen in Phase 0 from alora-plus (e.g. a well-known `*Service` / controller).

### Nice-to-have

- explore-lite compose ADR.
- Multi-hop impact.
- Graph goldens harness (like lexical goldens).
- Template dual-run / cutover (separate program of work).

## Next-session prompt

1. **Starting state** — ADR-0025 **Implemented** (required). ADR-0026 Pending. alora-plus path available; profile `alora`.
2. **Session objective** — EXECUTE ADR-0026 Phase 0 (measure) then Phase 1 (inbound neighbors); continue Phase 2–3 if time.
3. **Core pending** / **Open questions** / **Nice-to-have** — see above.
4. **Exit criteria** — inbound neighbors shipped + alora-plus measurement improvement + job mapping doc; defer explore/impact/template.
