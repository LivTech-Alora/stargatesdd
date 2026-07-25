# ADR-0001: One SQLite database per repository

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Earlier research explored global or per-specialist collection databases. StarGate-SDD needs isolation, simple discovery, and no shared registry.

## Decision

Store exactly **one** index database per repository at:

`<repo>/.StarGate-SDD/index.sqlite`

Specialists (code, text, …) share that DB. There is **no** global collections registry and **no** one-DB-per-specialist layout.

## Consequences

- Discovery walks repos and looks for `.StarGate-SDD/`.
- Cross-repo search must be explicit (caller passes `repo`); never silent fan-out.
- Embedding space and schema version are per-repo.
