# ADR-0045 — VS Code StarGate Environment panel (operator UX carve-out)

**Status:** Implemented  
**Date:** 2026-08-07  
**Architect:** NOW — exceptional PO carve-out for richer VS Code operator panel; extends ADR-0044; does **not** expand MCP tool surface; messIA / answer / embeddings stay DEFER; no invented token KPIs

## Objective

Ship a local-only **StarGate Environment** webview + dump command in `extensions/vscode-stargate-status/` so operators can see explained config, MCP tool help, and honest telemetry aggregates without claiming “MCP Running” or marketplace publish.

## Context

ADR-0044 delivered a thin status-bar traffic light + Run Doctor + tool QuickPick. Operators still need an at-a-glance explained view (home, MCP hits, active-context, doctor, index readiness) and a copyable dump. Broader UX (Restart MCP, marketplace) remains out of scope.

## Decision

1. Bump extension to **0.2.0**.
2. Add webview **StarGate Environment** (HTML generated in-extension; no React).
3. Data from existing health probes + cheap CLI (`doctor`, `status`, optional `report search`) when home/PATH resolves.
4. Accordion for the six MCP tools from `tools-catalog.ts`.
5. Honest metrics only when `telemetry.sqlite` exists (or CLI report returns real events); otherwise **“No telemetry yet”** — never fake zeros-as-activity or primary token KPIs. Optional `resultBytes/4` must be labeled **estimate only**.
6. Commands: `StarGate: Open Environment Panel`, `StarGate: Dump Environment` (Output channel **StarGate**); surface Open near top of status-bar QuickPick.
7. Keep traffic light + Doctor behavior.

## Non-goals

- Restart MCP / Claude session detection / “MCP Running”
- Marketplace publish
- messIA / `stargate_answer` / embeddings
- Skills-graph dependency
- Sales dashboard or fake tokens as primary metric
- New MCP tools or Codegraph aliases

## Phases

- [x] Phase 1 — Environment webview (explained sections + raw fold) + tool accordion + honest telemetry
- [x] Phase 2 — `Dump Environment` Output dump + palette icons + QuickPick entry
- [x] Phase 3 — Version 0.2.0, README, `npm run compile` / `package`, ADR closeout

## Exit criteria

- Extension `0.2.0`; `npm run compile` passes; `npm run package` produces VSIX
- Panel opens via palette + QuickPick; dump writes to Output **StarGate**
- No MCP surface change; no fake token KPIs; no Archive-as-SoT
- ADR Implemented → Archive; `docs/adr/README.md` + `docs/CONTINUITY.md` refreshed

## Pending decisions and gaps

### Core pending

- (none)

### Open questions

- Live auto-refresh cadence of webview beyond Refresh / reopen (v1: refreshHealth updates open panel)

### Nice-to-have

- Deeper SQL aggregates without spawning CLI; Claude chat deep-link; theme polish; marketplace (still DEFER)

## Implementation notes

- Sources: `src/environment.ts`, `src/environment-panel.ts`, `src/extension.ts`, `src/tools-catalog.ts`
- Local VSIX: `extensions/vscode-stargate-status/artifacts/stargate-status-0.2.0.vsix`
