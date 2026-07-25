# ADR-0007: Align stargate_answer to vertical search

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

`stargate_search` requires `specialist` + single-repo resolution and uses `QueryNormalizer`. `stargate_answer` previously accepted `repos[]` and called `RetrievalEngine.search` across multiple paths.

## Decision

- `stargate_answer` requires `query` + `specialist`.
- Optional `repo` / `mode` / `limit` match search.
- Resolve repo via `resolveSearchRepo` (no silent fan-out).
- Normalize query with `QueryNormalizer` before specialist `searchRankedResult`.
- Pass ranked hits as generation context to messIA.

## Consequences

- MCP schema and `AnswerUseCase` share the vertical contract with search.
- Multi-repo without `repo` returns `repo_required`.
