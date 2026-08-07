# Design notes

Living design notes for StarGate-SDD. When a note is fully superseded, move it to [`../Archive/`](../Archive/) and update [`../README.md`](../README.md).

| Note | Status |
|------|--------|
| [Index units and root resolution](./index-unit-roots.md) | Live — MCP roots / env / active context (ADR-0016 / 0019 / 0041) |
| [Durable index jobs](./durable-index-jobs.md) | Live — resume-on-boot (ADR-0020); MCP FS watcher (ADR-0040) + packages/ignore harden (ADR-0042); Phase 5 detach still deferred |
| [Codegraph jobs → StarGate tools](./codegraph-jobs-to-stargate.md) | Live — job map for lexical + neighbors (no Codegraph aliases) |

Archived research (not SoT): [`../Archive/20260731-database-specialist-research.md`](../Archive/20260731-database-specialist-research.md) — superseded by ADR-0035 / 0036. Historical baseline: [`../Archive/architecture-start-point-research.md`](../Archive/architecture-start-point-research.md).
