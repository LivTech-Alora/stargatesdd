# ADR-0002: Vertical search via specialist.searchRankedResult

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

A single retrieval engine that silently merged specialists and repos hid ownership and produced ambiguous rankings.

## Decision

- Each specialist implements `searchRankedResult(input) → RankedHit[]`.
- MCP exposes one `stargate_search` tool requiring `query` + `specialist`.
- When multiple repos exist, callers must pass `repo`; otherwise return `{ error: "repo_required", repos }`.
- No silent cross-repo merge on the happy path.
- Hybrid fusion (RRF) stays inside specialists (shared helper).

## Consequences

- Application `SearchUseCase` routes to exactly one specialist and one repo.
- Grep remains a separate tool (ADR-0003).
