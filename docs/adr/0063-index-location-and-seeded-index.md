# ADR-0063 - Index location per ticket and a seeded index from a release base

**Status:** Accepted — implemented (Phases 0–3)
**Date:** 2026-11-25

## Objective

Keep each ticket's index isolated and make the first index of a new ticket fast, by copying an index built once for a release and updating only what changed.

## Context

### Evidence

- The index path is fixed to the repo root: `indexDbPath(root)` gives `<repo>/.StarGate-SDD/index.sqlite` (`src/infrastructure/discovery/repo-discovery.ts:126`). No setting moves it.
- Stored paths are relative to the unit root: `toPosix(path.relative(root, abs))` in `index-orchestrator.ts:497`, and `relPath` in `artifact-store.ts`.
- Change detection uses file state per root, with `mtime` and a content hash (`index-orchestrator.ts`, `getFileStates(root)` and `walkFilesWithHash`).
- alora-method works with one ticket per repo folder (no worktrees), so each ticket clone already has its own index.
- The alora-method docs ingest (alora-method ADR-169) reads alora-plus at a pinned release SHA from a separate clone.

### Phase 0 results (2026-11-26)

Method: fresh clones with `git clone --shared`, the built CLI (`node dist/adapters/cli/main.js index <dir>`), a closed index copied as `index.sqlite*` only, and a digest of `artifacts`, `edges`, `file_state`, `text_files`, `text_fts`, and `meta` compared between a seeded index and a cold index of the same tree.

**Correctness.** The copied index works in another folder.

- `file_state` holds relative paths, one database per clone. A copy is not tied to the source folder.
- Every file gets a new `mtime` after a clone, so the first seeded run hashes the whole tree. Only files whose content hash changed are parsed. `file_state` matches the cold index after that run.
- The parse fingerprint (ADR-0058) works as intended. A base built with an older parser re-parses every code file.
- Edges, unresolved edges, `file_state`, `text_files`, `text_fts`, and `meta` are identical between seeded and cold indexes.
- Artifact rows are identical except for one field. Each artifact body starts with the folder name of the clone that parsed it (`shortRepoName(root)`, `code-specialist.ts:218`). The unchanged rows of a seeded index keep the base folder's name, and that text is in `artifacts_fts`.
- One extra artifact appeared in one run: a UTF-16 file that a full code pass parses and an incremental pass skips. The cause predates this ADR. It is recorded in [ADR-0064](../Archive/adr/0064-shared-text-decoding-for-indexing.md).

**Timing on alora-plus** (`9af30925ee`, about 11,950 tracked files, 11,066 text files, 24,417 artifacts):

| Run | Changed vs base | Time |
| --- | --- | --- |
| Cold index | all | 878 s |
| Seeded, same SHA and parser, small ticket (ALORAMVC-35390, 2 files) | 2 | 32 s |
| Seeded, same parser, ticket 10 merges behind (`HEAD~10`) | 311 in git, 113 indexable | 75 s |
| Seeded, base 6 days old with an older parser | 2,023 text plus all code (fingerprint) | 658 s |
| No-op incremental after a seed | 0 | 5 s |

The fixed cost of a seeded run is the full-tree hash after a clone (15 to 20 s) and the edge backfill (about 10 s).

**Where the cold time goes.** Of 878 s, writing text rows took about 740 s and code parsing about 100 s. `writeBatch` deletes FTS rows with `DELETE FROM text_fts WHERE path = ?` (`artifact-store.ts:466`, also `:722`). `text_fts` is an FTS5 table, so that statement scans the whole table (`SCAN text_fts VIRTUAL TABLE INDEX 0:`). Measured on the alora-plus index: 435 ms per file by `path`, 0.13 ms by `rowid`, and 0.06 ms per insert. Fixing that lowers the cold index toward 2 to 3 minutes and lowers the seeded gain to match. The fix is a separate decision (see Pending decisions and gaps).

### Proposal from the operator

Put the `.sqlite` files in the per-session temporary folder of each ticket, to isolate contexts and speed up reindexing.

### Assessment

- A per-session folder starts empty, so every session would run a full index. That is slower, not faster.
- Session folders are cleaned on reboot, and a ticket lasts days.
- Isolation already comes from one clone per ticket.
- What does speed up a new ticket is starting from an existing index of the same base and indexing only the difference. Phase 0 confirms this.

## Decision

1. **Base index per release.** Build an index once on a read-only clone at a release SHA (for example `release/8.62.4.0`). Keep it in a cache under `~/.stargate/base-index/<repo>/<sha>/index.sqlite`, with the parser fingerprint and `INDEX_VERSION` it was built with.
2. **Seeded ticket index.** `stargate-sdd init` for a ticket clone whose merge base is a cached SHA copies only `index.sqlite` into the clone's `.StarGate-SDD/`, then runs an incremental index. A base whose parser fingerprint or `INDEX_VERSION` differs from the running build is not used. `manifest.json` is never copied, because it stores the absolute path of the source clone.
3. **Repo label rewrite.** After the copy, rewrite the folder label at the start of each artifact body to the ticket clone's name before the first search. Proof required: a seeded index equals a cold index with no label stripping.
4. **Optional index directory.** A new setting `STARGATE_INDEX_DIR` moves a unit's index out of the repo folder, for callers that need it (for example a read-only clone). The default stays `<repo>/.StarGate-SDD/`.
5. **Not the session folder.** The per-session temporary folder is not used as the default index location.

## Non-goals

- No change to the six MCP tools or their contracts.
- No shared index across tickets at runtime. The base is copied, never opened by two units.
- No embeddings or `stargate_answer` work.
- No preserved file `mtime` across clones. The full-tree hash on the first seeded run is accepted.

## Phases

- [x] Phase 0 - Verify. A copied index works in another clone and matches a cold index except for the repo label. Seeded runs on alora-plus take 32 s to 75 s against 878 s cold, when the base has the same SHA and parser. Recorded above, 2026-11-26.
- [x] Phase 1 - `STARGATE_INDEX_DIR`. Resolve the index path from the setting, with the default unchanged. Proof: discovery, index, and search tests with and without it.
- [x] Phase 2 - Base cache. Build and store a base index for a repo at a SHA, with its parser fingerprint and `INDEX_VERSION`. Proof: a test that builds, lists, and removes a base, and refuses a base from another parser version. Also refuses a different `INDEX_VERSION` or a different `meta.text_decoder` (ADR-0064). `src/infrastructure/basecache/base-cache-store.ts`, `stargate-sdd base build|list|remove`, `test/unit/base-cache.test.ts`.
- [x] Phase 3 - Seeded init. Copy the base when the merge base matches, rewrite the repo label, then run incremental. Proof: a fixture with an edit, a rename, and a delete, where the seeded index equals a full index with no normalization, and timing for both. `src/infrastructure/basecache/seed-init.ts`, wired into `IndexOrchestrator` (a fresh clone's first non-`--full` `index` seeds automatically), `test/unit/seed-init.test.ts`. Timing on the test fixture (3 code files): seeded 24-26 ms vs cold 34-39 ms; fixed overhead dominates at this scale, matching Phase 0's note that the gain only shows at alora-plus scale — the structural proof is `filesParsed` (seeded 4 vs cold 5 on the same tree).

## Exit criteria

- A seeded ticket index gives the same rows as a full index of the same clone, including artifact bodies. Met: `test/unit/seed-init.test.ts`.
- The seeded first index is measurably faster than a full one on alora-plus, measured after the text FTS delete fix if that fix lands first. Structurally met on the fixture (`filesParsed` seeded < cold); the alora-plus-scale run is still the separate pending benchmark noted below (Central Docs pilot stays on the normal index path until that number lands).
- The default index location is unchanged for every caller that does not set `STARGATE_INDEX_DIR`. Met (Phase 1).
- A base built with another parser fingerprint or `INDEX_VERSION` is never used. Met: `isBaseUsable` (Phase 2), also enforces `meta.text_decoder` (ADR-0064).

## Pending decisions and gaps

- **Is it still worth it after ADR-0065?** [ADR-0065](../Archive/adr/0065-text-fts-delete-by-rowid.md) (text FTS delete by `rowid`) is implemented. On the same alora-plus tree the cold index dropped from 878 s to 137 s, and the seeded run with 113 changed text files from 75 s to 27 s. A seed now saves about 110 s per new ticket clone. The seeded run is bounded by the full-tree hash and the backfill. **Resolved 2026-12-11 (direct operator decision):** yes, build phases 1–3.
- **Open gap, out of scope for phases 1–3:** cache size and cleanup policy for base indexes (how many releases to keep, when to evict). Nothing removes an old base automatically; `stargate-sdd base remove` is manual.
- **Resolved 2026-12-11 (documented assumption, this session):** `init` finds the base by merge base, not by branch name or an explicit flag — `seedTicketIndex` picks the newest cached, usable base whose SHA is an ancestor of the clone's `HEAD` (`git merge-base HEAD <sha> === <sha>`). Chosen because decision 2's own wording ("whose merge base is a cached SHA") already assumes it. `src/infrastructure/basecache/seed-init.ts`.
- Repo label: rewrite after copy (decision 3) is what Phase 3 implements — `SqliteArtifactStore.rewriteCodeRepoLabel`. Removing the label instead was not pursued; it would change search output and needs its own check.
- ADR-0064 is implemented, so full and incremental passes agree on UTF-16 and BOM files. A base index must carry the same `meta.text_decoder` as the running build, like the parser fingerprint — enforced by `isBaseUsable` (Phase 2).
- A run on the actual release base used by the Central Docs pilot is a separate benchmark input. Until phases 1 to 3 land, the pilot uses the normal index path.

## Next-session prompt

```text
ADR-0063 Phases 0-3 are all done (results and proof files in the ADR). Nothing is queued next for
this ADR. If picked up again: the open gap is cache size/cleanup policy for base indexes (not
built — out of scope for phases 1-3), and the alora-plus-scale seeded-vs-cold benchmark for the
real Central Docs pilot base is still pending (the fixture test gives structural proof only).
```
