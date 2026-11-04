# ADR-0014 — Enricher passes and in-repository registry

**Status:** Implemented
**Date:** 2026-07-26

## Objective

Keep code enrichment modular and testable without introducing an external plugin runtime.

## Context

The Alora profile needed several ordered, product-specific enrichment steps. A single large enricher obscured ownership and made relation contracts difficult to test. Only one product currently requires this extension point, so external plugin loading would add operational and compatibility cost without a second consumer.

## Decision

- Enrichers are registered in repository code.
- The Alora enricher is an ordered pass pipeline: MVC5, SQL candidates, Ninject bindings, then JavaScript actions.
- Relations use shared typed names.
- The `csharp-attributes` enricher is the small in-repository example for extending the registry.
- External plugin loading is deferred until a second real product establishes the contract.

## Non-goals

- External plugin discovery or loading
- Edge evidence JSON
- `search_global`
- A `db` specialist or `aloradatabase` indexing

## Phases

- [x] Phase A — Define pass and relation contracts and split the Alora pipeline.
- [x] Phase B — Register in-repository enrichers and add the `csharp-attributes` example.
- [x] Phase C — Cover enrichers with focused tests and publish the live operator/developer guide.

## Exit criteria

- Focused enricher tests pass.
- The full repository test suite has no regressions.
- `docs/guides/code-enrichers.md` documents activation, contracts, and the external-loader deferral.

## Pending decisions and gaps

All ADR scope is complete. External plugin loading remains deferred without a pending ADR. Manual Alora precision validation is owned by ADR-0015.

## Next-session prompt

1. **Starting state** — ADR-0014 is implemented; pass-oriented Alora enrichment, typed relations, the in-repository registry example, focused tests, and the live guide are present.
2. **Session objective** — Execute pending ADR-0015 against `<repos>\alora-plus`.
3. **Core pending** / **Open questions** / **Nice-to-have** — Core: lexical index and relation validation. Open: observed precision defects only. Nice-to-have: deferred evidence metadata.
4. **Exit criteria** — ADR-0015 test ladder is recorded, regressions are fixed with focused tests, and repository documentation is refreshed.
