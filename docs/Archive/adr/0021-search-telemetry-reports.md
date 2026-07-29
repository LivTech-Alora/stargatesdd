# ADR-0021 — Search telemetry reports (lexical A/B)

**Status:** Implemented  
**Date:** 2026-07-27  
**Implemented:** 2026-07-28  
**Architect:** NOW — Phases 0–2 shipped (lexical Beta evidence + structured A/B dumps). Phase 3 dashboards / LLM eval = **deferred**.  
**Depends on:** Workspace telemetry sink from [ADR-0006](./0006-telemetry-sqlite-sink.md)  
**Related:** [ADR-0015](./0015-alora-plus-code-manual-validation.md), [ADR-0017](./0017-operator-distribution-npx-init.md), [ADR-0020](./0020-durable-index-jobs-resume-on-boot.md)  
**Docs:** [`../guides/search-quality-manual-tests.md`](../guides/search-quality-manual-tests.md), [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md), disposable harness [`../../tools/search-quality/`](../../tools/search-quality/)

## Objective

Enable **manual lexical A/B** for Beta text/code search quality by enriching existing search telemetry and adding a CLI report export — so operators can compare before/after ranking or index changes without an LLM judge or a new MCP tool.

## Decision (shipped)

1. **Extend existing workspace `telemetry.sqlite`** — no second telemetry store; keep ADR-0006 sink shape.
2. **Enrich retrieval payload:** lean fields — `ok`, `limit`, `topHits` (max **5**, no bodies), `rankChannelCounts`, `hitTypes`, optional tags `runLabel` / `goldenId` / `expectedPath` / `operatorNote` (≤200 chars). Helper: `src/infrastructure/telemetry/retrieval-payload.ts`.
3. **CLI `stargate-sdd report search`:** export JSON and/or Markdown from telemetry (events-only). Flushes live sink when available before read.
4. **CLI `stargate-sdd report compare`:** structured before/after dump from two `report search` JSON files (per-`goldenId` status + hit-rate delta). No LLM scoring.
5. **Phase 0 operator harness:** [`search-quality-manual-tests.md`](../guides/search-quality-manual-tests.md) + disposable [`tools/search-quality/`](../../tools/search-quality/) (`run-goldens.mjs --out`, goldens, checklist).
6. **Beta fixtures force `mode: lexical`.** Seven MCP tools unchanged.

## Non-goals

- LLM judge / auto scoring of relevance (Phase 3 deferred)
- Dashboards or hosted analytics (Phase 3 deferred)
- Populating or reporting `answers` / `provider_calls` for Beta
- New MCP tool
- npm publish coupling
- Wiring unused `queries` table (events-only)

## Phases

- [x] Phase 0 — Operator harness (guide + goldens placeholders).
- [x] Phase 1 — Enrich search telemetry + CLI `report search` (json|md); unit tests; optional MCP tags.
- [x] Phase 2 — Golden fixture harness / structured before-after dumps (`report compare`; `run-goldens.mjs --out`).
- [~] Phase 3 — **Deferred:** dashboards / auto scoring / LLM eval (backlog / post-Beta only if worth it).

## Exit criteria (met)

- Guide + kit support lexical before/after A/B without LLM.
- Retrieval payload enrichment + `report search` + `report compare` in `src/`; unit tests green.
- Phase 3 deferred with owner = DEFER LLM bucket / product ask.
- No new MCP tool.

## Pending decisions and gaps

### Core pending

- None for this ADR (Phase 3 deferred outside Implemented scope).

### Open questions (resolved)

- topHits = **5**; events-only; `report compare` on report JSON.

### Nice-to-have / deferred

- Phase 3 dashboards / LLM eval; optional CSV export.

## Next-session prompt

1. **Starting state:** ADR-0021 **Implemented** (Phases 0–2; Phase 3 deferred). Pending ADR queue empty. `npm test` green.
2. **Session objective:** npm publish when registry auth available, or backlog (response compact / MCP smoke / lexical polish).
3. **Core pending:** npm publish auth. **Open questions:** none blocking. **Nice-to-have:** 0021 Phase 3; 0020 Phase 4/5; LLM/embeddings/answer paths.
4. **Exit criteria:** Pick next workstream; keep lexical Beta green.
