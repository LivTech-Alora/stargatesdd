# ADR-0006: Telemetry — local SQLite + injectable sink

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Retrieval/MCP metrics must not require a remote backend, but tests and hosts need to inject sinks.

## Decision

- Default: `SqliteTelemetrySink` at `<workspace>/.StarGate-SDD/telemetry.sqlite`.
- Port: `TelemetrySink.record(event)`.
- Also ship `NullTelemetrySink` and `InMemoryTelemetrySink`.
- Telemetry never throws into the request path (best-effort flush).

## Consequences

- Optional future export to messIA is out of band (`messia-api-contract.md` §4).
