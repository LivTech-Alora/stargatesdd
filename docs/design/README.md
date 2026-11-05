# Design notes

Living design notes for StarGate-SDD. When a note is fully superseded, move it to [`../Archive/`](../Archive/) and update [`../README.md`](../README.md).

| Note | Status |
|------|--------|
| [Index units and root resolution](./index-unit-roots.md) | Live — location-derived tiers: discovery.json / MCP roots / tool args / git cwd (ADR-0016 / 0019 / 0057) |
| [Durable index jobs](./durable-index-jobs.md) | Live — resume-on-boot (ADR-0020); MCP FS watcher (ADR-0040) + packages/ignore harden (ADR-0042); Phase 5 detach still deferred |
| [Codegraph jobs → StarGate tools](./codegraph-jobs-to-stargate.md) | Live — job map for lexical + neighbors (no Codegraph aliases) |
| [Alora db daily + interactive setup research](./alora-db-and-interactive-setup-research.md) | Research — fact check + critique; sole NOW = ADR-0048 menu; 0047 → improvements. Superseded in part by ADR-0057 |
| [Alora epic default template](./alora-epic-default-template.md) | Live — ADR-0048 Phase 0 default config shape (confirm/remap UX); writes `discovery.json` via `init` (ADR-0057) |
| [Alora setup menu mockup](./mockups/alora-setup-menu-mockup.html) | Visual — interactive epic template UI (core + companions + index); superseded in part by ADR-0057 |
| [Improvements backlog](./improvements-backlog.md) | Live — P1–P3 / parked drafts (db daily readiness, hbs, css, enrichers, hints) |
| [Roslyn vs lexical ranking](./roslyn-lexical-ranking-opportunity.md) | Live — study only; Architect DEFER; measure existing-graph ranking (B) before any compiler sidecar |

Archived research (not SoT): [`../Archive/20260731-database-specialist-research.md`](../Archive/20260731-database-specialist-research.md) — superseded by ADR-0035 / 0036. Historical baseline: [`../Archive/architecture-start-point-research.md`](../Archive/architecture-start-point-research.md).
