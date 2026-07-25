# ADR-0009: Persistent translation cache

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

TranslateGemma results were cached only in-process (`Map`). Restarts re-hit Ollama for the same queries.

## Decision

KISS persistent cache:

- Workspace SQLite at `<workspace>/.StarGate-SDD/translate-cache.sqlite`.
- Key = content hash of normalized source text (lowercase).
- Value = translated English string + model metadata.
- `TranslateProvider` checks memory then disk before calling Ollama; writes on miss.

## Consequences

- Query-time translation is cheaper across process restarts.
- Cache is workspace-scoped (not per-repo), matching normalize usage across tools.
