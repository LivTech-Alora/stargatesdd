# ADR-0003: Grep is separate; no translate by default

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Raw string/FTS lookup must stay predictable for identifiers and literals. Query translation would break exact matches.

## Decision

- `stargate_grep` is a distinct tool from `stargate_search`.
- Grep uses raw FTS; **does not** run QueryNormalizer translation.
- Config `search.translateQuery.skipGrep: true` and `applyTo: ["search"]` encode this.

## Consequences

- Agents choose grep for exact tokens and search for NL / hybrid ranking.
