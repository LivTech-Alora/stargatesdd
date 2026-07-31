# ADR-0032 — Satellite mount / extraWalkRoots (parent-owned index)

**Status:** Implemented (in place — Archive closeout pending user authorization)  
**Date:** 2026-07-30  
**Architect:** NOW — extends lexical index + code-graph neighbors so alora-plus can include classic satellite trees (AloraBP, AloraDL, future API) in one SQLite unit without DLL reading or a second index stack.

## Objective

Mount external project trees into a **parent** index unit so satellites share the parent’s `<parent>/.StarGate-SDD/index.sqlite` and the same name-resolved graph as in-repo WebUI↔Services — **without reading DLLs**. Parent is the sole indexer for mounted paths; discover presents mounts as included walk roots, not sibling DBs.

## Context

Today `extraRoots` / `STARGATE_EXTRA_ROOTS` add **companion index units** (each may own its own `.StarGate-SDD/index.sqlite`). That is correct for multi-repo MCP workspaces, but wrong for Alora classic satellites that operators want **inside** the alora-plus graph:

| Path (example) | Role |
|----------------|------|
| `C:\Repo\alora-plus` | Parent index unit |
| `D:\Compartida\MisRepos\aloraclassic\AloraBP` | Satellite (VB/C# business) |
| `D:\Compartida\MisRepos\aloraclassic\AloraDL` | Satellite (data layer) |
| Future API tree | Satellite |

Demo bridge (plus → classic VB):

- Plus: `AloraWebApp.Services\DataServices\AloraClassicService.cs` → `GenerateClaimForDS`
- Classic: `AloraBP\ClaimGeneration_AloraPlus.vb` → class `GenerateClaim_AloraPlus`, method `GenerateClaimForDS`

Evidence (code SoT): `src/domain/index-unit.ts` (extra roots = units), `src/infrastructure/indexing/index-orchestrator.ts` (single-root walk), `src/infrastructure/discovery/repo-discovery.ts`, ADR-0001 one-DB-per-repo, ADR-0016 multi-folder units. VB parser already exists (`vbnet` in alora profile).

Cross-mount **edge `target_id` resolution** is owned by [ADR-0033](./0033-cross-mount-graph-resolution.md). Regression goldens / ranking refine: [ADR-0034](./0034-lexical-ranking-refine-and-regression-goldens.md).

## Decision

1. **New concept: `extraWalkRoots` (satellite mounts)** — Distinct from `extraRoots` (sibling index units). Mounts are walked and written into the **parent** DB only.
2. **Config shape (parent-owned)** — Persist under `<parent>/.StarGate-SDD/` (proposed filename `mounts.json`; EXECUTE may rename if a smaller extension of an existing config wins). Minimal schema:
   - `walkRoots[]`: absolute paths (or path + optional `id` label)
   - Optional per-root or global `excludePathPrefixes` / globs
   - Do **not** mount classic `Deploy/` or `Alora/` trees (operator exclude; document in seed/example)
3. **Walk merge** — Parent `IndexOrchestrator` walk includes each mount root (after exclude filters), same dirty/hash/parse pipeline as in-tree files. Artifacts land in parent sqlite.
4. **Path identity** — Store stable, unique `artifacts.path` values for mounted files (open question: mount-prefixed relative vs absolute — resolve in Phase 1; must not collide with parent-relative paths).
5. **Index ownership (no dual index)** — While a path is listed as a mount of an active parent:
   - Parent is sole indexer for that tree
   - Satellite standalone unit index is **disabled / ignored / redirected** (discover must not advertise a useful sibling DB for the same tree; CLI/MCP index of the satellite alone should no-op or warn and point at parent)
   - Search / neighbors / grep use parent `repo` (alora-plus path)
6. **Discover surface** — `stargate_discover` (and CLI discover) show mounts as **included roots / mount metadata** on the parent descriptor — **not** as separate `RepoDescriptor` siblings with their own `indexPath`.
7. **CLI / MCP** — Extend existing `index` / `discover` / `status` behavior; **no new MCP tools**. Optional CLI flags only if config file alone is insufficient for tests.
8. **Excludes** — Classic `Deploy` and `Alora` directories under aloraclassic are **out of mount scope** (do not walk). Reuse or extend text-exclude / walk-skip patterns where cheapest; do not invent a parallel exclude subsystem unless required.

## Non-goals

- Reading or reflecting on **DLLs** / IL / decompilation
- Merging two existing sqlite DBs; dual-write to satellite DB
- Changing ADR-0001 “one DB per repo” into multi-DB fan-in (mounts are walk roots of one parent DB)
- Replacing `extraRoots` companion units (keep both concepts)
- `search_global` / silent cross-repo fan-out
- Embeddings, QueryNormalizer, `stargate_answer`, messIA (DEFER)
- New MCP tools or Codegraph aliases
- Mounting entire `aloraclassic` root without excludes
- Overload/signature uniqueness (dogfood G6 — DEFER)

## Phases

- [x] Phase 1 — Config + path identity: `mounts.json` (or smallest equivalent) schema; load/validate; decide and document path encoding for out-of-tree files; unit tests for parse/normalize/exclude
- [x] Phase 2 — Walk merge: parent index walks `extraWalkRoots` into parent DB; exclude Deploy/Alora; dirty/hash/stamp behave like in-tree; focused indexer tests with fixture trees
- [x] Phase 3 — Ownership + discover/status: mounted paths not sibling index units; satellite index ignored/redirected; discover shows mounts on parent; status reflects parent readiness including mounts
- [x] Phase 4 — Operator seed + docs: example mounts for alora-plus → AloraBP + AloraDL (exclude Deploy/Alora); CONTINUITY / guide note; CLI smoke index parent with mounts
- [x] Phase 5 — Handoff gate for ADR-0033: mounted VB/C# symbols searchable under parent `repo` (lexical hit for `GenerateClaimForDS` / `GenerateClaim_AloraPlus` on ClaimGeneration path); `npm test` green

### Design amendments (session)

- **Satellites are examples, not product defaults.** Config is generic: parent declares arbitrary `walkRoots`. Classic AloraBP/AloraDL paths are dogfood/fixture examples only — never hardcoded core defaults.
- **Text specialist under mounts:** Mounted roots share the **same parent walk + same sqlite**. `specialist=text` searches that parent index (parent + mount text). Existing text-include/exclude rules apply to mount-encoded paths. No separate text DB; no silent cross-repo text fan-out.
- **Mounts vs extraRoots:** `extraWalkRoots` / `mounts.json` → parent DB; `extraRoots` / `STARGATE_EXTRA_ROOTS` → sibling index units.
- **Path identity (resolved):** `mount/<id>/<rel-within-mount>` (posix).
- **Ownership (resolved):** discover omits claimed mounts as sibling units; index of a mounted path alone warns and skips (index the parent).

## Exit criteria

- Parent index with configured mounts writes satellite source into **one** sqlite under the parent.
- Discover does **not** list mounted satellites as independent indexed repos; mounts appear as included roots on the parent.
- Indexing a satellite path alone while mounted does not create a competing live index for operator search (warn/redirect/ignore — pick one, document it).
- Deploy/Alora under classic are not walked when following the approved exclude list.
- No DLL I/O; no new MCP tools; no embeddings/answer work.
- `npm test` green; focused unit tests for config + walk ownership.
- Demo precondition for 0033: search under parent `repo` can find classic VB symbols from AloraBP after full/incremental index.

## Acceptance criteria (concrete)

| Scenario | Expectation |
|----------|-------------|
| Parent index + mounts AloraBP, AloraDL | Artifacts from both trees in `alora-plus/.StarGate-SDD/index.sqlite` |
| Discover (parent workspace) | One primary unit for alora-plus; mounts listed as included roots, not sibling DBs |
| Search `GenerateClaim_AloraPlus` / `GenerateClaimForDS`, `repo`=alora-plus | Hit path under AloraBP `ClaimGeneration_AloraPlus.vb` (after index) |
| Classic Deploy/Alora | Not present in file_state / artifacts from mount walk |
| Satellite as extraRoot (old model) vs mount | Documented distinction; mounts do not rely on dual DB |

## Files likely touched

- `src/domain/config.ts` / new mounts config module
- `src/infrastructure/indexing/index-orchestrator.ts`
- `src/infrastructure/discovery/repo-discovery.ts`
- `src/domain/index-unit.ts` / `src/domain/types.ts` (mount metadata on descriptor — optional)
- `src/application/discover.ts` / `index.ts` / `status.ts`
- `src/adapters/cli/main.ts` (if flags needed)
- `test/unit/*mount*` / indexer fixtures
- `docs/CONTINUITY.md`, optional guide snippet

## Validation plan

1. `node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0032`
2. Unit tests: mounts config; walk includes/excludes; ownership/discover shape
3. `npm test`
4. Manual: index `C:\Repo\alora-plus` with AloraBP + AloraDL mounts; discover; lexical search for `GenerateClaimForDS` under parent repo
5. Confirm no files under classic `Deploy` / `Alora` entered the parent index from mounts

## Pending decisions and gaps

### Core pending

- Exact on-disk config filename and JSON shape (`mounts.json` vs extending an existing file).
- Path identity encoding for mounted artifacts.
- Behavior when operator indexes satellite path directly while mounted (warn vs hard redirect vs ignore).

### Open questions

- Should mount `id` labels be required for stable path prefixes?
- How to detect “already mounted elsewhere” if two parents claim the same walk root? (KISS: document unsupported / last-writer; no distributed lock.)
- Interaction with MCP `extraRoots` when classic folders are also opened as workspace folders — prefer mount config over sibling unit when both present?

### Nice-to-have

- Setup wizard prompt for mounts (DEFER unless Phase 4 needs it)
- Auto-suggest ProjectReference-linked folders (belongs more to 0033; do not block 0032)

## Next-session prompt

1. **Starting state** — ADR-0032 Pending; depends on nothing. ADR-0033/0034 pending. Product cut 0025–0031 Implemented. `npm test` ~279.
2. **Session objective** — EXECUTE ADR-0032 phases in order; stop after Phase 5 gate (searchable mounted symbols) before deep graph work unless 0033 is in the same session plan.
3. **Core pending** / **Open questions** / **Nice-to-have** — Resolve path identity + ownership behavior before walk merge lands.
4. **Exit criteria** — Phases checked; parent DB holds AloraBP/AloraDL sources; discover ownership correct; Deploy/Alora excluded; ready for ADR-0033.
