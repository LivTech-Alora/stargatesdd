# ADR-0004: QueryNormalizer + TranslateGemma at query time only

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Spanish (and similar) queries need optional ES→EN help without indexing-time LLM cost or changing stored artifacts.

## Decision

- Port `QueryNormalizer.normalize(query) → NormalizedQuery`.
- Language detect is heuristic (no LLM).
- Optional TranslateGemma via Ollama runs **only at query time** when enabled and language matches.
- Never translate at index time; never mutate indexed bodies for translation.

## Consequences

- Search (and answer, after ADR-0007) may expand `lexicalQueries` / `embedText`.
- Grep stays raw (ADR-0003).
- Translation cache: see ADR-0009 (persistent).
