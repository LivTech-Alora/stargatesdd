# ADR orchestrator examples

These examples are advisory and never authorize ADR or git changes.

## Intake

1. Run `inspect-adrs.js`.
2. Separate observed evidence from the proposed decision.
3. Identify dependencies and explicit non-goals.
4. Present the proposed ADR scope and request approval.
5. After approval, create one pending ADR and update `docs/adr/README.md`.

## Execute one phase

1. Run `validate-adr.js <ID>`.
2. Mark the selected phase `[~]`.
3. Implement only that phase.
4. Run focused tests and the approved broader suite.
5. Mark `[x]` only after tests pass and refresh the next-session prompt.

## Close an implemented ADR

1. Validate the ADR and run `npm test`.
2. Resolve or assign every remaining gap.
3. Invoke `doc-keeper` and follow `.cursor/rules/phase-closure.mdc`.
4. Move the ADR to `docs/Archive/adr/` with `Status: Implemented`.
5. Refresh `docs/adr/README.md` and `docs/CONTINUITY.md`.
6. Re-run portfolio inspection before any authorized commit.
