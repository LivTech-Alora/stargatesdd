# ADR-0026 — Alora-plus lexical graph relations (neighbors / edges)

**Status:** Implemented  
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
| callees / outbound | `stargate_neighbors` `direction: "out"` (default) |
| callers / inbound | `stargate_neighbors` `direction: "in"` |
| how-does-X / explore | **deferred** (compose / explore-lite later ADR) |
| impact / blast multi-hop | **deferred** |

- Existing Alora enrichers already define relations (`calls-action`, `calls-sql`, `depends-on`, `interface-binding`, …) under `src/specialists/code/enrichers/alora/`. Tree-sitter also emits generic `calls` edges for supported languages.
- Evidence: prior alora-plus **lexical search** goldens 18/18; **graph** quality closed via Phase 0–2 measurements.

## Decision

1. **Primary validation target:** `alora-plus` with `STARGATE_CODE_PROFILE=alora`.  
2. **Self-dogfood:** optional MCP smoke on StarGate-SDD after changes; not the graph KPI.  
3. **Extend `stargate_neighbors`** with `direction: "out" | "in" | "both"` (default `"out"`).  
4. **Resolve `target_id`** at write time when the target name is unambiguous (or unique preferred structural type); backfill dangling edges when a unique target appears; optional offline repair script for existing indexes.  
5. **No** Codegraph naming, **no** ALORA template swap, **no** explore-lite in this ADR.  
6. Job mapping live doc: [`docs/design/codegraph-jobs-to-stargate.md`](../../design/codegraph-jobs-to-stargate.md).

## Non-goals

- messIA, embeddings, semantic/hybrid, `stargate_answer`.
- Multi-hop impact / explore-lite product tool (follow-on ADR if needed).
- Editing ALORAPLUS-MVC5 template rules/skills/pipeline (future session).
- Database-specialist revival; UI specialist.
- Perfect parity with Codegraph dynamic-dispatch / verbatim file dumps.
- npm publish.

## Phases

- [x] **Phase 0 — Baseline measure (alora-plus)**  
  **Done:** `tools/search-quality/runs/adr-0026-phase0-baseline.md` — 128231 edges, 100% dangling `target_id`; inbound-by-id gap; name inbound useful for interfaces.

- [x] **Phase 1 — Neighbors inbound (API + retrieval)**  
  **Done:** `direction` on retrieval + MCP; unit tests out/in/both; live smoke `IDocumentTypeService#48159` direction=in → 5 callers (name fallback on locked live DB).

- [x] **Phase 2 — Edge quality fixes (alora-plus)**  
  **Done:** unambiguous name / preferred-type `target_id` resolution + dangling backfill in `writeBatch`; `idx_edges_target_name`; CLI `--full`; offline remasure 0 → 26920 resolved (`adr-0026-phase2-remeasure.md`). Code ranking untouched — lexical goldens not re-run.

- [x] **Phase 3 — Job mapping doc + smoke**  
  **Done:** `docs/design/codegraph-jobs-to-stargate.md` linked from design README + CONTINUITY; CLI smoke in/out on alora-plus. Host MCP reload still required for IDE `direction` arg.

## Exit criteria

1. ADR-0025 already Implemented (dependency). — **met**
2. `stargate_neighbors` can return **inbound** relations (callers-style) with tests. — **met**
3. alora-plus baseline + post-fix measurement shows concrete improvement on listed symbols. — **met** (inById 0→5/2/1; edges resolved 0→26920 on repair copy)
4. No new MCP tool; no Codegraph aliases; lexical-only product cut intact. — **met**
5. `npm test` green; follow-on gaps (explore-lite, impact, template swap) explicitly deferred. — **met** (225/225)

## Pending decisions and gaps

### Core pending

- None for this ADR. Live alora-plus index still needs exclusive backfill or `index --full` when MCP releases the DB lock.

### Open questions

- None.

### Nice-to-have (deferred)

- explore-lite compose ADR.
- Multi-hop impact.
- Graph goldens harness (like lexical goldens).
- Template dual-run / cutover (separate program of work).

## Next-session prompt

1. **Starting state** — ADR-0026 **Implemented**. `npm test` 225/225. Reload MCP for `direction` on neighbors; optionally backfill/`index --full` alora-plus when unlocked.
2. **Session objective** — Product-cut graph jobs usable; next backlog is explore-lite / impact / template swap only if prioritized (not automatic).
3. **Core pending** / **Open questions** / **Nice-to-have** — see deferred list above.
4. **Exit criteria** — N/A (0026 closed); new work needs its own ADR.
