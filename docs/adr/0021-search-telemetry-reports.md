# ADR-0021 — Search telemetry reports (lexical A/B)

**Status:** Pending  
**Date:** 2026-07-27  
**Architect:** NOW — Phases 0–1 only (lexical Beta evidence). Phase 2+ / LLM metrics = DEFER.  
**Depends on:** Workspace telemetry sink from [ADR-0006](../Archive/adr/0006-telemetry-sqlite-sink.md) (implemented; Archive path for citation only)  
**Related:** [ADR-0015](./0015-alora-plus-code-manual-validation.md) (lexical validation evidence), [ADR-0017](./0017-operator-distribution-npx-init.md) (MCP install / Beta CLOSEOUT independent), [ADR-0020](./0020-durable-index-jobs-resume-on-boot.md) (independent — index jobs, not search reports)  
**Docs:** [`../guides/search-quality-manual-tests.md`](../guides/search-quality-manual-tests.md), [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md)

## Objective

Enable **manual lexical A/B** for Beta text/code search quality by enriching existing search telemetry and adding a CLI report export — so operators can compare before/after ranking or index changes without an LLM judge or a new MCP tool.

## Context

### Evidence

- [ADR-0006](../Archive/adr/0006-telemetry-sqlite-sink.md) established workspace-local `telemetry.sqlite` with an injectable sink (implemented).
- Search already writes `type: 'retrieval'` events (`SearchUseCase`) with payload fields such as `mode`, `resultCount`, `query`, `semanticSkipped`, `embeddingsCoverage`.
- Schema also defines a `queries` table (and answer/provider tables) that are **unused** by current search recording.
- There is **no** CLI report command today; operators must hand-query SQLite or eyeball MCP responses.
- Beta north star = **search without LLM** — lexical / lexicographic quality evidence only. LLM judge, answer latency, and provider metrics are out of scope for NOW.

### Assumptions

- Telemetry remains under the **workspace** root: `<workspace>/.StarGate-SDD/telemetry.sqlite` (not per-repo index DB).
- Operators can run `sqlite3` (or any SQLite client) for Phase 0 before Phase 1 ships.
- Seven MCP tools stay fixed; reports are CLI/docs only.

### Decision drivers

- Unblock Beta exit items 3–4 (validate lexical text + code search) with repeatable evidence.
- Extend what exists (events + payload) instead of a second store or MCP tool.
- Phase 0 must let operators **start tests today** with no code change.

## Decision

1. **Extend existing workspace `telemetry.sqlite`** — no second telemetry store; keep ADR-0006 sink shape.
2. **Enrich retrieval payload** (Phase 1): add lean fields such as `rankChannelCounts`, success/`ok` vs error, and optional `topPaths` / `topScores` (bounded; token-first). Do not dump full hit bodies into telemetry.
3. **CLI `stargate-sdd report search`** (Phase 1): export JSON and/or Markdown summaries from telemetry — **no new MCP tool**.
4. **Phase 0 = operator harness first:** document sqlite3 cheat-sheet queries + a golden query list so manual A/B can start before code lands.
5. **Force / document `mode: lexical`** for Beta fixtures and golden queries (hybrid/semantic paths may exist in code — do not use them for Beta evidence).
6. **Non-goals** for this ADR’s NOW phases: LLM-as-judge, dashboards, answer/provider metrics investment, 8th MCP tool, coupling reports to npm publish.

## Non-goals

- LLM judge / auto scoring of relevance
- Dashboards or hosted analytics
- Populating or reporting `answers` / `provider_calls` for Beta (DEFER with LLM bucket)
- New MCP tool (keep seven-tool surface)
- npm publish coupling ([ADR-0017](./0017-operator-distribution-npx-init.md) Phase 2 remains independent)
- Durable index jobs ([ADR-0020](./0020-durable-index-jobs-resume-on-boot.md) — independent)
- Silent cross-repo search or `search_global`

## Phases

- [ ] Phase 0 — **Operator harness:** golden queries (text + code), sqlite3 cheat sheet / guide section, how to run before/after manual tests. **No code required to start.** Deliverable: [`../guides/search-quality-manual-tests.md`](../guides/search-quality-manual-tests.md).
- [ ] Phase 1 — **Enrich search telemetry + CLI `report search` (json|md);** unit tests for payload shape and report formatting.
- [ ] Phase 2 — **DEFER** until ranking work needs it: golden fixture harness / structured before-after dumps.
- [ ] Phase 3 — **DEFER:** dashboards / auto scoring / LLM eval.

## Exit criteria

### NOW (Phase 0)

- Guide exists with golden query placeholders (text + code), `mode: lexical` contract, and sqlite3 examples against `telemetry.sqlite`.
- Operator can run a fixed query set, capture top hits manually (or via current events), and compare a before/after session without waiting for Phase 1.
- Beta evidence stays lexical-only (no Ollama/messIA required).

### When Phase 1 is scheduled

- Retrieval payload includes agreed lean enrichment fields.
- `stargate-sdd report search` emits JSON and Markdown from workspace telemetry.
- Focused unit tests cover payload + report; `npm test` green.
- Still no new MCP tool; still no LLM metrics as Beta exit.

## Pending decisions and gaps

### Core pending

- Complete Phase 0 guide content (fill golden queries for the target workspace under test).
- Schedule Phase 1 (telemetry enrich + CLI report) when manual A/B shows CLI convenience is worth the diff.

### Open questions

- Exact bounds for `topPaths` / `topScores` (e.g. top 5 vs top 10) — decide in Phase 1 with KISS default.
- Whether unused `queries` table should stay unused (prefer enriching `events.payload_json` only for NOW) or be wired later — default: **events only** until Phase 1 design review.
- Default workspace root for `report search` when MCP vs CLI differ — mirror existing CLI workspace resolution.

### Nice-to-have

- Phase 2 fixture dumps for automated regression of ranking changes
- Phase 3 dashboards / LLM eval (post-Beta only if worth it)
- Optional CSV export — only if JSON/MD prove insufficient

## Next-session prompt

1. **Starting state:** ADR-0021 Pending; Phases 0–1 NOW, 2–3 DEFER. Guide skeleton at `docs/guides/search-quality-manual-tests.md`. Telemetry events exist; CLI report not implemented. Beta = lexical search without LLM.
2. **Session objective:** **Start ADR-0021 Phase 0 immediately** — flesh golden queries for the operator’s target repo(s), run before baseline with `mode: lexical`, record sqlite3 / MCP hit notes so manual lexical A/B can begin.
3. **Core pending:** Phase 0 complete enough to start tests; Phase 1 when scheduled. **Open questions:** topPaths bounds; events-only vs `queries` table. **Nice-to-have / DEFER:** Phase 2–3; LLM eval; ADR-0020.
4. **Exit criteria:** Phase 0 guide usable for manual lexical text+code tests today; Phase 1 deferred until scheduled (not blocking start of tests).
