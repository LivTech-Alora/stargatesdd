# ADR-0015 — Alora-plus code manual validation

**Status:** Pending
**Date:** 2026-07-26

## Objective

Refine and validate the `code` index for `C:\Repo\alora-plus` with the `alora` profile, lexical retrieval only, and no dependency on `aloradatabase`.

## Context

ADR-0014 introduced pass-oriented Alora enrichment and focused fixtures. A real-repository validation is required to measure discovery, indexing, lexical retrieval, and relation precision before expanding the architecture. StarGate still requires its per-repository SQLite index for artifacts, edges, and FTS; "no DB" here means no `db` specialist and no `aloradatabase` join.

## Decision

- Validate from general health checks toward specific Alora relation spot-checks.
- Set `STARGATE_CODE_PROFILE=alora`.
- Disable embeddings explicitly and use lexical search only.
- Keep the index at `C:\Repo\alora-plus\.StarGate-SDD\index.sqlite`.
- Do not mutate `alora-plus` source for incremental validation unless a safe temporary edit is fully reverted.
- Absorb only minimal enricher fixes demonstrated by a failing fixture or real-repository spot-check.

## Non-goals

- Embeddings or Ollama
- A `db` specialist or indexing/joining `aloradatabase`
- `search_global`
- External enricher plugins
- messIA answer generation

## Phases

- [x] Phase 1 — Build and run the full unit suite, including enricher fixtures.
- [ ] Phase 2 — Discover the workspace and verify repository/status routing.
- [ ] Phase 3 — Index `alora-plus` with the Alora profile and embeddings disabled.
- [ ] Phase 4 — Exercise lexical `code` search and raw grep.
- [ ] Phase 5 — Inspect `exposes-endpoint`, `calls-sql-strong`, `interface-binding`, and `calls-action` neighbors.
- [ ] Phase 6 — Verify repeat/incremental indexing without persistent source mutation.
- [ ] Phase 7 — Spot-check SQL and MVC precision; absorb only demonstrated minimal fixes.

## Manual validation results

### Automated baseline

- Pending final checkpoint results.

### Workspace and indexing

- Pending.

### Retrieval and relations

- Pending.

### Incremental behavior and precision

- Pending.

## Exit criteria

- `npm run build` and `npm test` pass.
- Discovery and status identify `alora-plus` and its per-repository index.
- A full/repeat index completes with the `alora` profile and embeddings disabled.
- Lexical search and grep return representative C# and JavaScript results.
- Representative Alora relation types are observable and spot-checked.
- Any absorbed precision fix has a focused regression test.
- Results and remaining gaps are recorded here; on completion this ADR moves to `docs/Archive/adr/`.

## Pending decisions and gaps

### Core pending

- Execute Phases 2–7 with the available CLI/MCP surface.
- Record exact commands, counts, representative results, and blockers.

### Open questions

- Which real-repository call patterns expose remaining SQL or MVC precision defects?
- Does the current CLI expose enough search and neighbor operations, or must MCP/manual SQLite inspection complete the ladder?

### Nice-to-have

- Edge evidence metadata, only under a future approved ADR.
- CLI search parity, if the current MCP-only retrieval surface blocks repeatable operator validation.

## Next-session prompt

1. **Starting state** — ADR-0014 is implemented and archived; checkpoint build/tests pass; ADR-0015 is the only pending ADR; StarGate remains a seven-tool standalone package.
2. **Session objective** — Complete ADR-0015 against `C:\Repo\alora-plus` using the Alora profile, lexical mode, no embeddings, and no `db` specialist or `aloradatabase`.
3. **Core pending** / **Open questions** / **Nice-to-have** — Core: discovery, index, search/grep, neighbors, repeat indexing, precision checks. Open: observed relation precision and CLI/MCP coverage. Nice-to-have: evidence metadata or CLI parity under separate approval.
4. **Exit criteria** — All feasible phases are checked, exact evidence and blockers are recorded, minimal fixes have tests, `npm test` passes, and completed ADR-0015 is archived with CONTINUITY refreshed.
