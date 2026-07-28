# ADR-0022 — Per-repo text path exclusion config

**Status:** Implemented  
**Date:** 2026-07-28  
**Architect:** NOW — unblocks Beta lexical validation across repos with different structures; small diff; aligns [ADR-0001](./0001-one-db-per-repo.md) one-db-per-repo.  
**Related:** [ADR-0001](./0001-one-db-per-repo.md) (per-repo `.StarGate-SDD/`), [ADR-0015](../../adr/0015-alora-plus-code-manual-validation.md) (alora-plus lexical validation), [ADR-0021](../../adr/0021-search-telemetry-reports.md) (lexical A/B evidence; archive penalty multiplier lives in `text-lexical-ranking.ts`)

## Objective

Replace the hardcoded `docs/Archive` constant in `doc-archive-policy.ts` with a **simple per-repo exclusion list** under `<repo>/.StarGate-SDD/`, so each indexed repo can skip its own cemetery paths at text collect, purge stale paths on re-index, and apply the existing archive penalty in ranking — without workspace-level config, env vars, or glob complexity for Beta.

## Context

### Evidence

- Previously `src/domain/doc-archive-policy.ts` exported a single code constant (`DOC_ARCHIVE_PATH_SEGMENT = 'docs/Archive'`) and `isDocArchivePath()` used in three places:
  - **Collect** — `text-specialist.ts` skips archive paths at index time.
  - **Purge** — `index-orchestrator.ts` removes stale archive paths from the index on re-index.
  - **Ranking** — `text-lexical-ranking.ts` applies `archivePenaltyMultiplier` (0.4) via `isDocArchivePath()`.
- StarGate-SDD needs `docs/Archive` excluded; **alora-plus** has a different layout and may need no text exclusions (or its own list) — a single hardcoded segment does not scale for multi-repo Beta.
- Per-repo index DB already lives at `<repo>/.StarGate-SDD/index.sqlite` ([ADR-0001](./0001-one-db-per-repo.md)); operator-local artifacts in `.StarGate-SDD/` are gitignored (`.gitignore`).
- **Agent governance** (doc-keeper, north-star Archive isolation) is a separate layer — agents must not read `docs/Archive/` unless the user asks; this ADR covers **index + retrieval policy only**.

### Assumptions

- Exclusions are **repo-relative path prefixes** (posix-style, case-insensitive match) — not globs, not workspace-wide.
- Missing file or empty `pathPrefixes` = index all text paths (no exclusions).
- Ranking multiplier stays in code (`TEXT_LEXICAL_RANKING.archivePenaltyMultiplier` in `text-lexical-ranking.ts`) — not configurable per repo for Beta.
- Operators create/edit `text-exclude.json` locally per repo; no npm publish or setup wizard dependency for Beta.

### Decision drivers

- Unblock Beta exit items 3–4 (lexical text + code validation) when repos have different doc cemetery layouts.
- Smallest change: one JSON file, one loader, replace `isDocArchivePath` call sites — no new MCP tool, no env schema.
- Align with one-db-per-repo: exclusion policy travels with the repo's `.StarGate-SDD/` directory.

## Decision

1. **Per-repo config file:** `<repo>/.StarGate-SDD/text-exclude.json` with shape `{ "pathPrefixes": string[] }`.
2. **Path prefix semantics:** A path is excluded when its repo-relative posix path (case-insensitive) starts with any listed prefix (after normalizing `\` → `/` and trimming leading `./`). Prefixes should not include leading `/` unless intentional.
3. **Three runtime uses** (same helper, loaded once per repo per operation):
   - **Text index collect** — skip excluded paths via `isTextExcludedPath()` in `text-specialist.ts`.
   - **Re-index purge** — remove indexed paths that match an exclusion prefix in `index-orchestrator.ts`.
   - **Lexical ranking** — apply `archivePenaltyMultiplier` when path matches an exclusion prefix in `text-lexical-ranking.ts`; multiplier unchanged in code.
4. **Remove `doc-archive-policy.ts`** — replaced by `src/domain/text-exclude-config.ts` (`loadTextExcludePrefixes`, `isTextExcludedPath`).
5. **Default operator seed:** StarGate-SDD repo uses `pathPrefixes: ["docs/Archive"]` in local `.StarGate-SDD/text-exclude.json`; alora-plus may ship an empty list or omit the file.
6. **`.StarGate-SDD/` remains gitignored** — operator-local; optional future versioned `.stargate/` config is DEFER (not Beta).

### `text-exclude.json` example

```json
{
  "pathPrefixes": [
    "docs/Archive"
  ]
}
```

### JSON schema (informal, Beta)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `pathPrefixes` | `string[]` | yes | Repo-relative path prefixes; empty array = no exclusions |

Validation: Zod schema in `src/domain/text-exclude-config.ts`; invalid file → `console.warn` and treat as empty list.

## Non-goals

- Workspace-level or multi-repo exclusion config
- Environment variables for exclusions or ranking multiplier
- Configurable `archivePenaltyMultiplier` per repo (stays in `text-lexical-ranking.ts`)
- Glob patterns, regex, or `.gitignore`-style rules
- Changing doc-keeper / agent Archive isolation rules
- New MCP tool or CLI wizard for editing excludes (manual file edit is fine for Beta)
- Versioned committed `.stargate/` config directory (DEFER)
- Code specialist exclusions (text specialist only for this ADR)

## Phases

- [x] Phase 1 — **Schema + loader:** Zod schema for `text-exclude.json`; load from `<repo>/.StarGate-SDD/text-exclude.json`; helper `isTextExcludedPath(path, prefixes)`; unit tests for normalization and prefix matching. Missing/invalid file → empty prefixes.
- [x] Phase 2 — **Wire index collect + purge:** Replace `isDocArchivePath` in `text-specialist.ts` and `index-orchestrator.ts` with loaded prefixes; purge any indexed path matching current prefixes on re-index. Integration/unit tests for skip + purge.
- [x] Phase 3 — **Wire ranking:** Replace `isDocArchivePath` in `text-lexical-ranking.ts`; penalty still uses `TEXT_LEXICAL_RANKING.archivePenaltyMultiplier`. Update ranking unit tests.
- [x] Phase 4 — **Docs + golden re-run:** Remove `doc-archive-policy.ts`; document operator setup in guides; seed StarGate-SDD `text-exclude.json` locally; re-run ADR-0021 lexical goldens / manual A/B to confirm no regression.

## Exit criteria

All phase exit criteria met (2026-07-28): `npm test` 97/97 green; lexical goldens 9/10 hits (T5 `CONTINUITY.md` miss pre-existing).

## Implementation notes

- Loader: `src/domain/text-exclude-config.ts` with mtime-based memoization per file path.
- Invalid/malformed JSON or Zod validation failure → warn + empty prefixes.
- UTF-8 BOM stripped before JSON parse (Windows editor compatibility).
- Operator docs: `docs/guides/zero-to-operator-test.md`, `search-quality-manual-tests.md`.

## Deferred (post-close)

- `stargate-sdd init` / `doctor` emitting sample `text-exclude.json`
- alora-plus empty-config confirmation for ADR-0015
- `doctor` reporting loaded `pathPrefixes` per registered repo
- Versioned `.stargate/text-exclude.json` committed in repo (operator opt-in)
- ADR-0021 Phase 2 fixture automation asserting excluded paths never appear in top hits
