# ADR-0008: Deleted-file cleanup on incremental reindex

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

Incremental indexing compared content hashes for dirty files but never removed rows for files deleted from disk.

## Decision

On each index pass (full or incremental):

1. Walk current files → set of relative paths.
2. Diff against `file_state` paths.
3. For missing paths: delete artifacts (cascade embeddings/edges/queue), text_files + text_fts, and `file_state` rows via `SqliteArtifactStore.removeByPaths`.

## Consequences

- `IndexProgress.filesDeleted` / `pathsRemoved` report cleanup.
- Search no longer returns symbols from deleted files after the next index.
