# ADR-0061 — Remove folder mounts from this version

**Status:** Implemented
**Date:** 2026-11-16
**Architect: NOW — user-explicit simplification of operator install and configuration for the lexical + graph product cut. Folder mounts leave this version. Single-repo indexing stays. This does not reopen embeddings, answer, or the generic LLM port. Reintroduction is a later decision that starts from the preservation record below.**
**Related:** [ADR-0048](../../adr/0048-interactive-alora-product-setup-index-policies.md) (Alora `init` Screen E offers classic mounts), [ADR-0053](../../adr/0053-discovery-configuration-single-source-of-truth.md) (optional `units[].mounts` on `discovery.json`), [ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) (companion index units and MCP roots — these stay). Historical archive decisions 0032, 0033, 0034, and 0038 introduced satellite mounts; they are not reopened here and are not the source of truth. Live operator notes: [`../../guides/satellite-mounts.md`](../../guides/satellite-mounts.md), [`../../guides/smoke-vscode-claude-code-mounts.md`](../../guides/smoke-vscode-claude-code-mounts.md).

## Objective

Remove folder mounts from this version's operator install and configuration, and keep a concrete record of how mounts work in the current code so a later decision can restore them. Writing this ADR does not change product behavior.

## Context

### Evidence

- A folder mount is a satellite directory walked into the **parent** repo's sqlite. It is not its own index unit and not its own database. Indexed paths look like `mount/<id>/<path-inside-the-satellite>`.
- The operator use that this version is dropping is classic product folders such as `AloraBP` and `AloraDL`, mounted under a parent (typically `alora-plus`) so VB source is searchable in the parent index. Those products will become static DLLs. Mount prompts, `mounts.json`, and an extra walk are install complexity this version does not need.
- Code today still loads and indexes mounts. `setup` does not write them. `init` does. Specialists and the index orchestrator read `<parent>/.StarGate-SDD/mounts.json` at walk time.
- Companion folders (`--extra-roots`, `discovery.json` units, MCP `roots/list`, tool `extraRoots`) are a different mechanism. Each companion can own `<unit>/.StarGate-SDD/index.sqlite`. ADR-0057 roots stay.

### Assumptions

- Static DLL products are ordinary build dependencies of the indexed repo. This version does not open them, reflect IL, or index their source trees.
- Operators who still have a `mounts.json` on disk keep that file until an implementation phase says otherwise. This ADR does not delete files.
- The user accepted this decision in writing on 2026-11-16 and will direct implementation next. No code change ships with the document.

### Decision drivers

- Mount install asks for classic paths, writes a second config file, and teaches the indexer a second walk root. That cost remains only while those folders are source products.
- Keeping the walk after the products are DLLs would index trees the operator no longer maintains as source, or would force a mount recipe that no longer matches the product layout.
- Deleting the implementation without a record would make a later restore a rediscovery. The record below is the restore map.
- Removing companion-unit discovery or MCP roots would undo multi-repo indexing (beta exit item 2, ADR-0057). That is a different feature.

## Decision

1. Folder mounts leave this version's operator install and configuration. The product path is indexing the repo (and any companion index units already declared as their own roots). Satellite folders are not configured, prompted, or walked into the parent sqlite.
2. `AloraBP` and `AloraDL` are not mounted. Once they are static DLLs, the indexed repo consumes them as normal dependencies. StarGate does not add DLL or IL indexing. The existing rejection of DLL reflection stays.
3. Companion index units stay: `discovery.json` units, `stargate-sdd init --extra-roots`, MCP roots, and tool `extraRoots`. Those paths are separate repositories with their own sqlite, not mounts.
4. Implementation has landed as a clean cut. StarGate does not read `mounts.json`, does not walk mount roots, does not write `mounts.json`, and does not skip indexing a folder because a parent claims it as a mount. A leftover file stays on disk. A leftover `units[].mounts` key is stripped when `discovery.json` is parsed so the rest of the file still loads, and that key does not create a walk. That is leftover-key tolerance, not a supported feature. There is no migrator.
5. Putting mounts back is a new decision. It should start from the preservation record in this file, not from a fresh design pass. The preservation record describes the code as of 2026-11-16, before this removal.

## Current implementation (preservation record)

This section describes the code as of 2026-11-16. It is a restore map. It is not a decision to keep the feature live.

### What a mount is

A mount is an extra **walk root** owned by a parent repo. Files under that root are stored in the parent's `<parent>/.StarGate-SDD/index.sqlite` with the path prefix `mount/<id>/`. Search and neighbors use the parent repo only. There is no second database and no silent cross-repo fan-out.

That is different from an extra **index unit**:

| | Mount | Companion / extra root |
|--|-------|------------------------|
| Config | `<parent>/.StarGate-SDD/mounts.json`, or `discovery.json` `units[].mounts` which `init` copies into that file | `discovery.json` units, MCP roots, tool `extraRoots`, `init --extra-roots` |
| Index | Parent sqlite only | Each unit may have its own sqlite |
| Discover | Metadata on the parent. The satellite path is removed from the sibling-repo list | Each path is its own `RepoDescriptor` |
| Search `repo` | Parent path | Explicit repo per unit |

Runtime identity is `encodeMountPath` / `decodeMountPath` (`MOUNT_PATH_PREFIX = "mount/"`). A parent tree that itself contains a top-level `mount/` directory can collide with that prefix. Mount ids are sanitized to letters, digits, `.`, `_`, and `-`. A missing id becomes the folder basename. Duplicate ids become `<id>-2`, `<id>-3`.

Product names such as `AloraBP` and `AloraDL` are not hardcoded in `loadMountsConfig`. The Alora `init` template is what offers those two folders.

### Config file

Path helper: `mountsConfigPath` in `src/domain/config.ts` (`MOUNTS_FILE = "mounts.json"`).

Schema (`MountsConfigSchema` in `src/domain/mounts-config.ts`):

```json
{
  "walkRoots": [
    { "id": "AloraBP", "path": "<classic>/AloraBP", "excludePathPrefixes": ["Deploy", "Alora"] }
  ],
  "excludePathPrefixes": [],
  "sourceHash": "sha256:…"
}
```

- `walkRoots[].path` may be absolute or relative. The loader resolves it with `path.resolve` (process cwd), then skips the root when the directory is missing.
- `excludePathPrefixes` on the file apply to every mount. Per-root prefixes are appended. Both are matched against the path **inside** the mount, not against the `mount/<id>/` prefix.
- `sourceHash` is optional. `init` writes it only when deriving the file from an existing `discovery.json` (`inputHash` of that contract). The Alora template writer does not set it.
- Missing, unreadable, or invalid JSON yields `{ walkRoots: [] }` plus a stderr warning. The loader caches by file mtime (`clearMountsCache` is the test reset).

`discovery.json` (ADR-0053) may also carry mounts, but the indexer does not read that array. Shape: `units[].mounts[]` with required `id` and `path`, optional `excludePathPrefixes` (`DiscoveryMountSchema` in `src/domain/discovery-config.ts`). Relative mount paths resolve against the epic directory (parent of `.StarGate-SDD/`), which is stricter than `mounts.json`'s cwd resolve. `parseDiscoveryConfig` / `canonicalizeUnit` perform that resolution.

### How the operator writes mounts

`stargate-sdd setup` does not create mounts. It only prints that `stargate-sdd init` writes discovery, mounts, and excludes (`src/adapters/cli/setup.ts`). `doctor` does not check mounts.

`stargate-sdd init` (`src/adapters/cli/init.ts`, flags in `src/adapters/cli/main.ts`):

- `--mounts` / `--no-mounts` and `--classic-sticky` are parsed and passed into the Alora template. `--extra-roots` is **not** a mount flag. It lists companion index units (`resolveCompanionExtraRoots` in `src/adapters/cli/detect-extra-roots.ts`).
- If a `discovery.json` already exists, `init` does not rewrite it. It calls `writeDiscoveryMountsJson` (`src/adapters/cli/discovery-setup.ts`) for every unit whose `mounts` array is non-empty, and `seedDiscoveryExcludePrefixes` also copies mount exclude prefixes into that unit's `text-exclude.json` when that file is being seeded.
- If no contract exists and the Alora template runs (`src/plugins/alora/cli/init-template.ts` → `runAloraProductTemplateFlow`):
  - Screen E asks `Classic mounts on alora-plus?`. Default is yes when `suggestClassicMountPaths` finds `<classic>/AloraBP` or `<classic>/AloraDL` on disk.
  - `isForbiddenPlusMountPath` refuses paths whose basename is `aloradatabase` or `dbo`, and refuses an `aloradatabase` path that also contains a `dbo` segment. The template never writes a database tree as a mount.
  - The `aloraclassic` companion row has `preferMounts: true` and is not sticky by default, so the wizard prefers mounting BP/DL over indexing the whole classic tree as its own unit.
  - `writeAloraClassicMountsJson` writes `<primary>/.StarGate-SDD/mounts.json` with ids `AloraBP` and `AloraDL` and per-root excludes `Deploy` and `Alora`.
- `buildDiscoveryDocument` does not emit a `mounts` field. A fresh Alora `init` therefore writes `mounts.json` from the template and a `discovery.json` that does not list those mounts. A later `init` on that contract will not regenerate `mounts.json` unless someone added `units[].mounts` by hand.
- `src/plugins/alora/cli/alora-defaults.ts` does not invent a `mounts.json`.

### How discovery and indexing use mounts

1. `FilesystemRepoDiscovery.discover` (`src/infrastructure/discovery/repo-discovery.ts`) builds candidates from `workspaceRoot` plus `extraRoots` (sibling units). Nested `.git` expansion runs only for a single parent with no extra roots and without `skipNestedGit`.
2. `describeRepo` calls `loadMountsConfig`, scans each walk root while detecting specialists (`scanRepo` walks those directories), and attaches `mounts` on `RepoDescriptor` when the list is non-empty (`src/domain/types.ts`).
3. `collectClaimedMountPaths` then drops any candidate whose path equals a parent's walk root. A mount is not listed as its own repo.
4. `IndexUseCase.execute` (`src/application/index.ts`) calls `findMountOwner`. If the requested path is a walk root of a discovered parent, it warns and skips: index the parent instead.
5. `IndexOrchestrator.indexRepo` (`src/infrastructure/indexing/index-orchestrator.ts`) loads the same walk roots, walks the parent tree, then walks each mount. Stored paths for mount files go through `toIndexedPath`. `mountSkipPredicate` drops text-exclude hits and mount exclude hits before hash and parse. `walkFilesWithHash` takes the mount list and uses `toIndexedPath` for the satellite walk.
6. Collect paths match that walk:
   - `CodeSpecialist.collect` / `listFiles` (`src/specialists/code/code-specialist.ts`)
   - `TextSpecialist.collect` / `listFiles` (`src/specialists/text/text-specialist.ts`)
   - `DbSpecialist.collect` / `listSqlFiles` (`src/specialists/db/db-specialist.ts`)
7. Edges store `sourcePath` as that indexed path (`mount/<id>/…`). Retrieval has no mount-specific branch. Neighbors work because the satellite symbols sit in the parent `artifacts` / `edges` tables. Same-database name backfill (`--repair-targets` and the orchestrator's backfill) can link a parent symbol to a mounted symbol when the name is unambiguous. There is no DLL read on this path.
8. `src/application/workspace-plan.ts`, `workspace-sync.ts`, and `workspace-enable.ts` do not read mounts. They operate on index units.
9. MCP `resolveToolRoots` (`src/adapters/mcp/resolve-tool-roots.ts`) and `McpRootsCache` resolve **index units** (discovery.json, then MCP roots, then tool `workspaceRoot` / `extraRoots` / `repos`, then git toplevel). They do not read `mounts.json`. Mounts apply later, inside discover and index, once a unit path is known.
10. The file watcher does not special-case mount roots. It follows the resolved index-unit roots.

### VS Code surface

`extensions/vscode-stargate-status/src/environment-panel.ts` renders a mounts block from the status snapshot (`RepoStatus.mounts`) and a **Manage mounts** button. `manage-actions.ts` `manageMountsHonest` picks a parent unit and offers: open `<unit>/.StarGate-SDD/mounts.json`, prefill `init` in a terminal (not auto-run), or reindex. The panel is not the source of truth. The file and the CLI are.

### Tests that lock the current behavior

- `test/unit/mounts-config.test.ts`
- `test/unit/mounts-index.test.ts`
- `test/unit/cross-mount-backfill.test.ts`
- `test/plugins/alora/alora-product-template.test.ts`
- `test/unit/vscode-excludes-report.test.ts` (mount file shown in the excludes report)

### Key symbols

| Symbol | File |
|--------|------|
| `MountsConfigSchema`, `loadMountsConfig`, `encodeMountPath`, `decodeMountPath`, `toIndexedPath`, `mountSkipPredicate`, `findMountOwner`, `collectClaimedMountPaths`, `mountsToDescriptors` | `src/domain/mounts-config.ts` |
| `mountsConfigPath`, `MOUNTS_FILE` | `src/domain/config.ts` |
| `DiscoveryMountSchema`, `canonicalizeUnit` | `src/domain/discovery-config.ts` |
| `MountDescriptor`, `RepoDescriptor.mounts`, `RepoStatus.mounts` | `src/domain/types.ts` |
| `writeDiscoveryMountsJson`, `seedDiscoveryExcludePrefixes` | `src/adapters/cli/discovery-setup.ts` |
| `runAloraProductTemplateFlow`, `suggestClassicMountPaths`, `isForbiddenPlusMountPath`, `writeAloraClassicMountsJson` | `src/plugins/alora/cli/alora-product-template.ts` |
| `aloraInitTemplate` | `src/plugins/alora/cli/init-template.ts` |
| `FilesystemRepoDiscovery` | `src/infrastructure/discovery/repo-discovery.ts` |
| `IndexUseCase.execute` | `src/application/index.ts` |
| `IndexOrchestrator.indexRepo`, `walkFilesWithHash` | `src/infrastructure/indexing/index-orchestrator.ts` |
| `resolveToolRoots` | `src/adapters/mcp/resolve-tool-roots.ts` |
| `manageMountsHonest` | `extensions/vscode-stargate-status/src/manage-actions.ts` |

## Consequences

- `setup` and `init` do not ask for satellite folders and do not write `mounts.json`. Indexing a normal repo root is unchanged.
- Classic `AloraBP` / `AloraDL` source is not walked into the parent index. Those products are consumed as static DLL dependencies of the indexed repo. StarGate does not read DLL or IL.
- Lexical search and graph neighbors run on whatever the parent and companion units contain. Rows already stored under `mount/<id>/` remain until the next parent reindex, which no longer collects them.
- Companion multi-repo indexing stays (`discovery.json` units, MCP roots, tool `extraRoots`, `init --extra-roots`).
- A leftover `mounts.json` stays on disk and is not read. A leftover `units[].mounts` key does not fail parsing and does not create a walk.
- Live operator docs no longer teach mount setup. The preservation record in this file stays the restore map. ADR-0048 and ADR-0053 are not archived here. The unsigned ADR-0048 checklist no longer asks for Screen E or `mounts.json`.
- A later version can restore mounts from the preservation record. Code under `src/` is the source of truth.

## Non-goals

- Removing companion index units, MCP roots, `discovery.json` as the unit set, or `init --extra-roots` (ADR-0057)
- DLL or IL reflection, a new specialist, or a new MCP tool
- Embeddings, QueryNormalizer, `stargate_answer`, or the generic LLM port
- Redesigning discovery, ranking, or graph neighbors beyond stopping the satellite walk
- Deleting or rewriting `docs/Archive/`, or closing ADR-0048 / ADR-0053
- Deleting operator `mounts.json` files, or adding a migrator
- A doctor hint that reads a leftover `mounts.json` (that would keep a read path)

## Phases

- [x] Phase 1 — Operator config: stop `init` Screen E, `--mounts` / `--no-mounts` / `--classic-sticky`, `writeAloraClassicMountsJson`, and `writeDiscoveryMountsJson`. Leave companion `--extra-roots` and `discovery.json` units. Verify `init` no longer prompts for classic mounts and no longer writes `mounts.json`.
- [x] Phase 2 — Index and discover: stop walking `loadMountsConfig` roots in the orchestrator and in the code, text, and db collectors; stop advertising mount metadata and stop the `findMountOwner` skip. Single-repo and companion-unit indexing stay. Verify focused unit tests for the new contract.
- [x] Phase 3 — Operator surface leftovers: Environment panel mount block and Manage mounts; live guides that tell operators to configure mounts; tests that still require a mount walk. Do not edit `docs/Archive/`. Verify the panel no longer offers mount management.

## Exit criteria

- [x] Operator install and `init` do not ask for or write folder mounts
- [x] Indexing a repo does not walk satellite roots from `mounts.json` into the parent sqlite
- [x] Discover does not present satellite folders as mounts and does not hide a path solely because a parent mount claims it
- [x] Companion units, MCP roots, and tool `extraRoots` still resolve as their own index units (ADR-0057)
- [x] No DLL/IL indexer, no new MCP tool, no embeddings or answer work
- [x] Live operator docs no longer teach mount setup; this ADR remains the restore record
- [x] Focused tests cover the removed surface and the surviving single-repo / companion-unit path

## Pending decisions and gaps

### Core pending

- None for this ADR. ADR-0048 and ADR-0053 stay open for their own sign-off. The 0048 checklist no longer asks for Screen E.

### Open questions

- Resolved: a leftover `mounts.json` stays on disk, unread and undeleted.
- Resolved: a leftover `units[].mounts` key is ignored at parse time. It is not a validation error and it does not create a walk.

### Nice-to-have

- Rejected: a doctor note for a leftover `mounts.json`. That note would keep a read of the file.

## Next-session prompt

1. **Starting state** — ADR-0061 is Implemented. Folder mounts are gone from install, the parent walk, and the Environment panel. Companion roots (ADR-0057) stay. `npm test` is green (434 tests).
2. **Session objective** — The next pending operator gate is the unsigned ADR-0048 checklist in `docs/CONTINUITY.md`. Do not archive 0048 or 0053 from this ADR.
3. **Core pending** — 0048 manual sign-off. **Open questions** — none left on mounts. **Nice-to-have** — none (doctor hint rejected).
4. **Exit criteria** — This removal is closed. The next exit is a recorded ADR-0048 checklist result.
