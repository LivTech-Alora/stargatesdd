# ADR-0050 — Operator index progress, cheap-first specialists, cross-root concurrency

**Status:** Implemented  
**Date:** 2026-08-12  

**Architect: NOW — improves operator TTFV and setup pain for the lexical product cut; REJECT HTML setup UI, new MCP tools, messIA/answer/embeddings reopen.**

## Objective

Make multi-root indexing feel alive and usable sooner:

1. **P0 — Progress / heartbeat** on CLI `index` and setup Index-now (stderr status: unit, specialist pass, counts; braille spinner or updating line).
2. **P1 — Cheap-first** within a unit: run lean lexical (`text`) before heavier `code` / `db` so search becomes usable earlier.
3. **P2 — Cross-repo concurrency** optional `--concurrency N` (default 1, max 3); setup Index-now may use 2 when ≥2 units. Per-root sqlite → safe across roots. Clear OK/fail summary.

## Context

- Operators wait through long cold indexes with little feedback; setup Index-now was sequential and silent beyond start/end lines.
- Default specialist order was `code` then `text`, delaying grep/search readiness.
- Each root already has its own `.StarGate-SDD/index.sqlite` (ADR-0001), so parallelizing across roots is safe with a small pool.

## Decision

| Priority | Change |
|----------|--------|
| P0 | Extend `progress-log` with TTY heartbeat / braille spinner; wire CLI `index` + setup Index-now `onProgress`. No HTML UI. |
| P1 | `orderSpecialistsCheapFirst`: `text` → `code` → `db` (then unknowns). Apply in orchestrator for every index unit (defaults + explicit ids). |
| P2 | `IndexUseCase` + CLI `--concurrency N` (clamp 1–3); setup Index-now default concurrency 2 when ≥2 units; per-unit try/catch + OK/fail summary. |

Extend existing `stargate-sdd index` / setup Index-now only — no parallel subsystems.

## Non-goals

- New MCP tools; HTML setup in MCP; UI specialist
- Glob/grep specialists; messIA / answer / embeddings
- Intra-repo parallel specialist passes (still sequential within a unit)
- Raising concurrency above 3 without a follow-on ADR

## Phases

- [x] Phase 1 — Progress / heartbeat helpers + CLI + Index-now wiring (unit tests for pure helpers)
- [x] Phase 2 — Cheap-first specialist order (defaults + orchestrator; update expecting tests)
- [x] Phase 3 — Cross-root concurrency pool + CLI flag + setup Index-now summary (unit tests for clamp/pool)
- [x] Phase 4 — Docs tip (`install-from-scratch` / CONTINUITY) + ADR closeout when green

## Exit criteria

- [x] stderr shows live progress during `index` and setup Index-now
- [x] Within a unit, `text` runs before `code`/`db`
- [x] `--concurrency N` respected (default 1, max 3); setup Index-now uses ≤2 by default when multi-unit
- [x] Focused unit tests green; no new MCP tools
- [x] Live docs mention progress + concurrency flag

## Pending decisions and gaps

### Core pending

- (none)

### Open questions

- None blocking (spinner vs newline when concurrency > 1: use newlines to avoid `\r` fights) — shipped.

### Nice-to-have

- MCP `stargate_index` multi-root concurrency (leave default 1 unless product asks)

## Next-session prompt

1. **Starting state** — ADR-0050 Implemented/Archived; index UX shipped on develop.
2. **Session objective** — Resume ADR-0048 manual test / closeout, or ADR-0049 panel smoke.
3. **Core pending** / **Open questions** / **Nice-to-have** — MCP multi-root concurrency optional; 0048 manual sign-off.
4. **Exit criteria** — Operator dogfood of progress + `--concurrency` optional.

## Related

- ADR-0016 (multi-root index units / default specialists)
- ADR-0018 / ADR-0048 (setup / Index-now)
- ADR-0001 (one sqlite per repo)

## Implementation map

| Area | Path |
|------|------|
| Progress UI | `src/infrastructure/indexing/progress-log.ts` |
| Concurrency pool | `src/infrastructure/indexing/concurrency.ts` |
| Cheap-first order | `src/infrastructure/discovery/repo-discovery.ts` (`orderSpecialistsCheapFirst`) |
| Orchestrator | `src/infrastructure/indexing/index-orchestrator.ts` |
| Use case | `src/application/index.ts` |
| CLI | `src/adapters/cli/main.ts` (`--concurrency`) |
| Setup Index-now | `src/adapters/cli/setup.ts` (`defaultRunIndexNow`) |
