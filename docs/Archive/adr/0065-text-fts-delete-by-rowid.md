# ADR-0065 - Delete text FTS rows by rowid, not by path

**Status:** Implemented
**Date:** 2026-11-26

## Objective

Make writing text rows cost the same whatever the index size, so a full index of alora-plus spends seconds, not minutes, storing text.

## Context

### Evidence

- `writeBatch` stores each text file with an upsert in `text_files`, then `DELETE FROM text_fts WHERE path = ?`, then an insert into `text_fts` (`src/infrastructure/sqlite/artifact-store.ts:461-474`). `removeByPaths` deletes the same way (`artifact-store.ts:722`).
- `text_fts` is an FTS5 table (`schema.sql`). FTS5 has no index on an ordinary column. The plan for that delete is `SCAN text_fts VIRTUAL TABLE INDEX 0:`. Every file deleted scans every stored text.
- Measured on 2026-11-26 on the alora-plus index (11,066 text rows): 435 ms per file deleted by `path`, 0.13 ms by `rowid`, 0.06 ms per FTS insert.
- alora-plus cold index (ADR-0063 phase 0): 878 s total, about 740 s writing text rows, about 100 s parsing code. A seeded run with 113 changed text files spent 31 s on the same step.
- Batching does not help: the writes already run in one transaction. Parallel writers do not help: SQLite has one writer, and the cost is the scan, not CPU.

### Decision drivers

- Smallest change that removes the scan. No change to search output.
- Existing indexes must keep working without `--full`.

## Decision

1. **`text_files.fts_rowid`.** Add a nullable `fts_rowid INTEGER` column to `text_files`. It holds the `rowid` of the file's row in `text_fts`. An explicit column is used instead of the implicit `text_files.rowid`, because `VACUUM` may renumber implicit rowids.
2. **Write path.** For each text file: read `fts_rowid` by `path` (primary key lookup). When present, `DELETE FROM text_fts WHERE rowid = ?`. Insert into `text_fts`, then store the new `lastInsertRowid` in `text_files` with the upsert. A new file does no delete.
3. **Remove path.** `removeByPaths` reads `fts_rowid` and deletes from `text_fts` by `rowid`, then deletes the `text_files` row.
4. **One-time migration on open.** When the column is missing: add it, then fill it with one pass over `text_fts` (`SELECT rowid, path`), keeping the highest `rowid` per path. Delete `text_fts` rows that are not the kept row for a path in `text_files` (duplicates and orphans). The column itself marks the migration; no `meta` row is written, so a migrated index and a fresh one keep identical `meta`. No re-parse and no `INDEX_VERSION` bump.
5. **Search is unchanged.** `sqlite-retrieval.ts` keeps querying `text_fts` by `MATCH`.

## Non-goals

- No change to the six MCP tools or their contracts.
- No change to `artifacts_fts`. It already uses external content keyed by `artifacts.id`.
- No parallel indexing and no change to the walk, hashing, or parsing.

## Phases

- [x] Phase 1 - Schema column, write path, remove path, and migration in `artifact-store.ts`. Proof: unit tests for edit, rename, delete, and re-index giving one `text_fts` row per `text_files` row, and a migration test from an index without the column that keeps search results and removes duplicates. Verified 2026-11-26: `test/unit/text-fts-rowid.test.ts` (2 tests), `tsc --noEmit`, and the full suite (65 files, 478 tests) pass.
- [x] Phase 2 - Measure on alora-plus. Record the cold index time and the text write time against the ADR-0063 phase 0 baseline (878 s cold, about 740 s writing text). Verified 2026-11-26 on an alora-plus clone at `9af30925ee~10` (11,066 text files, 24,417 artifacts):

  | Run | Before | After |
  | --- | --- | --- |
  | Cold index | 878 s | 137 s |
  | Text write step (cold) | about 740 s | about 6 s |
  | Seeded index, 113 changed text files (ADR-0063) | 75 s | 27 s |
  | No-op on an existing index, including the one-time migration | 5 s | 4.5 s |

  After migration of the existing index: 11,066 `text_files` rows, 11,066 `text_fts` rows, no null or broken `fts_rowid`. `text_fts MATCH` results for seven queries (terms, `AND`, `NOT`, phrase, prefix) are identical before and after migration, and identical to a cold index built with the old code. A seeded and a cold index built with the new code have identical `text_files`, `text_fts`, `file_state`, and edges.

## Exit criteria

- No statement filters `text_fts` by `path`.
- Each `text_files` row has exactly one `text_fts` row, and the reverse, after edit, rename, delete, and migration.
- Lexical text search returns the same paths and snippets before and after the change on the same tree.
- The alora-plus cold index text write step drops from minutes to seconds.
- `npm test` passes.

## Pending decisions and gaps

- None. ADR-0063 re-states how much a seeded index still saves (its Pending decisions and gaps).

## Result

Shipped 2026-11-26. `text_files.fts_rowid` links each text file to its `text_fts` row. `writeBatch` and `removeByPaths` delete by that rowid (`src/infrastructure/sqlite/artifact-store.ts`). `ensureTextFtsRowidColumn` migrates an older index once on open.

Divergence from the plan: the migration writes no `meta` row. The column marks it, so a migrated index and a fresh one keep identical `meta` rows (needed by ADR-0063).

Evidence: phase 1 and phase 2 above. alora-plus cold index went from 878 s to 137 s, and the text write step from about 740 s to about 6 s. Search output was unchanged.
