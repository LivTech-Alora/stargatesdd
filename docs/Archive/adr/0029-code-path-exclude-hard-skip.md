# ADR-0029 — Hard-skip `text-exclude` paths in code collect

**Status:** Implemented  
**Date:** 2026-07-30  
**Architect:** NOW — improves lexical code retrieval on alora-plus by omitting grunt/vendor-generated noise from the index (not only ranking penalty); extends ADR-0022 without new MCP tools or config formats.

**Related:** [ADR-0022](./0022-per-repo-text-exclude-paths.md) (per-repo `text-exclude.json`), [ADR-0015](./0015-alora-plus-code-manual-validation.md) (alora-plus lexical validation)

## Objective

Make `<repo>/.StarGate-SDD/text-exclude.json` `pathPrefixes` hard-skip **code** indexing (same as text), so operators can exclude generated bundles from search by editing one local file — not only deprioritize them in ranking.

## Context

### Evidence

- ADR-0022 wires `pathPrefixes` for text collect skip, re-index purge, and ranking penalty.
- Non-goal of 0022: “Code specialist exclusions (text specialist only).”
- `CodeSpecialist.collect` ignored `text-exclude.json`, so purge removed rows and code collect re-indexed them (e.g. `AloraWebApp.WebUI/Scripts/site.js` from Grunt).
- Code lexical ranking applied a 0.4× penalty for excluded paths — insufficient for large generated bundles.

### Assumptions

- Keep filename `text-exclude.json` and prefix semantics (no rename, no globs).
- Ranking penalty remains defense-in-depth for stale rows.
- Operator-local file under gitignored `.StarGate-SDD/`; alora-plus seeds grunt outputs as a local default.

### Decision drivers

- Lexical quality on alora-plus without LLM.
- Smallest diff: reuse loader + `isTextExcludedPath` in code collect.
- Operator can add more prefixes in the same file.

## Decision

1. **Code collect skip:** `CodeSpecialist.collect` loads `loadTextExcludePrefixes(repoPath)` and skips files where `isTextExcludedPath(rel, prefixes)`.
2. **Keep purge + ranking** from ADR-0022 unchanged.
3. **Filename unchanged:** still `text-exclude.json` (covers text + code index policy).
4. **alora-plus operator seed** (local, not committed by StarGate): grunt outputs —
   - `AloraWebApp.WebUI/Scripts/site.js`
   - `AloraWebApp.WebUI/Scripts/site-basic.js`
   - `AloraWebApp.WebUI/Content/site.css`
   - `AloraWebApp.WebUI/Scripts/templates/js`
5. **Docs:** guides note code hard-skip + alora-plus grunt example.

## Non-goals

- Renaming `text-exclude.json`
- Globs / `.gitignore` rules / env vars
- New MCP tool or CLI wizard
- Excluding entire `Scripts/` (would drop useful view sources)
- Changing ranking multipliers
- Committing `.StarGate-SDD/` into alora-plus git (operator-local)

## Phases

- [x] Phase 1 — Wire `isTextExcludedPath` in `CodeSpecialist.collect`; unit/integration test (skip + purge stay excluded).
- [x] Phase 2 — Seed `C:\Repo\alora-plus\.StarGate-SDD/text-exclude.json` with grunt prefixes; update operator guide + CONTINUITY.
- [x] Phase 3 — Closeout: `npm test` green; ADR → Archive; refresh `docs/adr/README.md`.

## Exit criteria

- Excluded `.js` paths produce no code artifacts on index; non-excluded still index.
- Re-index after adding prefixes keeps excluded code paths out of `artifacts`.
- `npm test` green.
- Guide documents code hard-skip + alora-plus grunt seed.

## Implementation notes

- Code: `src/specialists/code/code-specialist.ts` skip after path resolve.
- Tests: `test/unit/text-exclude-index.test.ts` (ADR-0029 describe).
- Operator file: `alora-plus/.StarGate-SDD/text-exclude.json` (gitignored locally).

## Deferred

- `doctor` reports loaded `pathPrefixes`
- Optional committed sample under `docs/guides/` examples (not `.StarGate-SDD/`)
