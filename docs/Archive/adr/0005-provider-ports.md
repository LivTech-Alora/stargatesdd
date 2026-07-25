# ADR-0005: Provider ports — Embed / Generate / Retrieve

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Providers must be swappable without coupling the domain to HTTP clients or a specific product stack.

## Decision

Three ports:

| Port | v1 default | Role |
|------|------------|------|
| `EmbeddingProvider` | Ollama (`nomic-embed-text`) | Document/query vectors |
| `GenerationProvider` | messIA (`POST /api/process`) | Opt-in synthesis for `stargate_answer` |
| `RetrievalEngine` / specialists | StarGate SQLite | Lexical / semantic / graph retrieval |

StarGate **owns** indexes and retrieval. messIA does not read `.StarGate-SDD` DBs.

## Consequences

- Composition root wires adapters; tests inject mocks.
- Future messIA embedding adapter is contract-only until implemented (see `messia-api-contract.md`).
