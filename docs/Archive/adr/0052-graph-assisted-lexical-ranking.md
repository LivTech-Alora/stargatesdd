# ADR-0052 — Graph-assisted lexical ranking and class-seed inbound neighbors

**Status:** Implemented
**Date:** 2026-08-13

**Architect: NOW — improves lexical retrieval and ADR-0026 graph neighbors using edges already in SQLite; no LLM.**

## Objective

Use **existing** hop-1 graph edges to (1) answer inbound `stargate_neighbors` on concrete C# classes and (2) give identifier-like `stargate_search` queries a **secondary** graph signal. Lexical FTS stays the retrieval engine and the dominant score. No Roslyn, no new MCP tools, no embeddings.

## Context

Live operator bug: `stargate_neighbors(ReportRepository, direction=in)` returned empty because Alora DI `depends-on` edges target `I*` interfaces, not the implementing class. Lean MCP mapping omitted empty arrays, so the payload looked like `{ok:true}` with no `neighbors` / `count`. Ranking (`lexicalSearch` / `applyCodeLexicalRanking`) still ignored those edges.

Evidence (alora-plus, ~152k artifacts): class seed inbound count 0; the same interface seed (`IReportRepository` / ADR-0026 `IDocumentTypeService`) already returned DI callers. Tests had seeded `IDocService`, so the class-seed case was untested.

Experiment B in [`../../design/roslyn-lexical-ranking-opportunity.md`](../../design/roslyn-lexical-ranking-opportunity.md): after the FTS candidate set, join hop-1 `edges` (identifier queries only). Roslyn remains DEFER.

## Decision

1. **Hop-1 inbound seed expansion via `implements`** (class → `I*` → union inbound). Lean mapper always keeps `neighbors: []` and `count: 0`. No hops=2 rewrite.
2. **Identifier-like queries** (PascalCase / camelCase / `I`-prefix / at most two tokens; no LLM) get a **secondary** hop-1 graph signal in `lexicalSearch`. Exact-name floor and BM25 stay dominant. Prefer **re-rank existing hits**; optional depth-1 expansion is capped (`+8`) and excludes `calls` (avoid `Save`/`Get` explosion).
3. Documented weight table (do not mix an unbounded relation soup):

| Relation | Additive bonus | Expand missing hits? |
|----------|----------------|----------------------|
| `depends-on` | 8 | yes |
| `implements` | 7 | yes |
| `interface-binding` | 7 | yes |
| `extends` | 5 | yes |
| `calls` | 3 | no (re-rank only) |

Bonus capped at 10. Expansion base score 10 (still below exact-name 24). Graph SQL failure must not empty the lexical list.

## Non-goals

- Roslyn / MSBuild sidecar / `SemanticModel` / `FindReferences`
- Embeddings, `stargate_answer`, QueryNormalizer-on-search, TranslateGemma
- Candidate expansion depth > 1
- New MCP tools or Codegraph aliases
- Replacing Tree-sitter
- Cherry-pick from `C:\Repo\roslyn`
- Method-contains callers unless already a clean stored edge (DEFER — G6 / overload identity)
- Changing the six-tool MCP contract

## Phases

- [x] Phase 1 — Class-seed inbound via `implements` + lean `neighbors`/`count` always present (neighbors-direction + lean-response tests green; live `ReportRepository` in-count 4)
- [x] Phase 2 — Identifier-query hop-1 join into `lexicalSearch` / ranking adapter (implement now)
- [x] Phase 3 — Dogfood on ALORAMVC-35629 live indexes (read-only; do not reindex 152k unless missing)

## Exit criteria

- Unit tests: identifier query ranks a `depends-on`/`implements` neighbor above a weak lexical coincidence; prose query unchanged; empty graph does not crash; Phase 1 inbound class-seed + lean `[]` still pass — **met**
- Identifier queries can promote graph-related hits already in (or hop-1-capped into) the candidate set — **met** (alora-plus `ReportRepository` / `IReportRepository`)
- Prose queries do not regress (classifier skips graph boost) — **met**
- Dogfood evidence: [`../../design/adr-0052-dogfood-aloramvc-35629.md`](../../design/adr-0052-dogfood-aloramvc-35629.md)
- **Kill** if identifier MRR would be expected to drop, or prose Precision@10 is clearly worse — **not triggered**; ranking join ships

## Pending decisions and gaps

### Core pending

- None for this ADR

### Open questions

- How often hop-1 `calls` would help identifier queries if expansion were allowed (left out of v1 expansion; UI dogfood only re-ranked an existing `calls` hit)

### Nice-to-have

- Telemetry tag when graph boost fires (lean MCP drops hit metadata)
- Depth>1 / explore-lite (already DEFER)
- Method-contains callers / overload identity (G6 DEFER)
- Roslyn sidecar (DEFER; experiment C still gated)

## Next-session prompt

1. **Starting state** — ADR-0052 Implemented/Archived. Identifier hop-1 ranking + class-seed inbound neighbors shipped. Focused ranking/neighbors tests green. Full `npm test` still has 2 pre-existing `cli-setup` hook-home failures in this worktree (unrelated to 0052).
2. **Session objective** — Operator **manual test** of ADR-0048 (checklist in CONTINUITY). Do not reopen Roslyn.
3. **Core pending** / **Open questions** / **Nice-to-have** — 0048 manual sign-off (blocking that ADR). 0052 leftover: `calls` expansion still off; G6 overloads and Roslyn sidecar stay DEFER.
4. **Exit criteria** — Manual checklist PASS → CLOSEOUT ADR-0048; six MCP tools unchanged.
