# Plan - Split the alora specialist into an optional plugin

Status: **implemented** (2026-11-04) under option 2 (plugin folder inside this package). Decision record: [ADR-0058](../adr/0058-optional-alora-plugin.md). Phase 8 (separate npm package) stays deferred.

Scope: `C:\Repo\stargatesdd` only. `C:\Repo\alora-method` was not read or changed.

## Goal

1. The core stays generic: lexical search (code, text, db), graph neighbors, language parsers. It works with no alora code loaded.
2. Alora (domain enrichers, `alora` profile, `alora-plus` folder hint, product `init` wizard) sits behind a plugin seam, switched on or off per machine.
3. A separate install stays possible later without changing the contract (Phase 8, gated).

"Specialists" here means the code enrichers and the `init` wizard, not the alora-method skills.

## Changes from the first draft

| Draft | Revised | Why |
|-------|---------|-----|
| Phase 1 stops for approval | ADR written as Accepted, work continues | The user asked to implement the plan |
| Registry under `src/specialists/code/plugins/` | `src/plugins/` (types, registry, builtin catalog) | Plugins contribute more than code enrichers (folder hints, `init` templates) |
| Toggle by config key / env | `~/.stargate/plugins.json` + `stargate-sdd plugins` CLI; `STARGATE_PLUGINS` override | `doctor` flags MCP entries that carry env (ADR-0057), so env cannot be the operator switch |
| Keep `--alora-template` when the plugin is on | Generic `--template <id>` / `--no-template` | Core must not own plugin flags; no backward-compat requirement |
| Phase 4: warn and recommend a reindex | Parse fingerprint in `meta`; next index re-parses and prunes once | Content-hash incremental indexing never re-parses unchanged files; a warning alone leaves stale edges |
| — | Prune code artifacts of paths a full pass no longer produces | Disabling alora drops C# / VB / Razor / XML from the default languages; their symbols would stay forever |
| — | Phase 7: dead code, deprecated, obsolete and absorbed tests | Requested: no zombie code |
| — | `npm run build` prunes orphaned `dist/` outputs | Moved modules left old `.js` files that `pack` and `setup` would ship |

## Phases and results

Baseline (Phase 0): `npm run build` OK; `npm test` 59 files / 433 tests passed.

### Phase 0 - Verify the unknowns

- Index metadata: `meta` key/value table (`schema.sql`), `getMeta` / `setMeta` in `artifact-store.ts`. Nothing recorded the enrichers or profile.
- Incremental runs re-parse only content-dirty files (`index-orchestrator.ts`, `file_state`); `writeBatch` replaces edges only for re-parsed paths. So toggling enrichers needs a forced re-parse.
- Code settings come from `createStarGateContext` (`composition.ts`) for both MCP and CLI.

### Phase 1 - Decision record

`docs/adr/0058-optional-alora-plugin.md`. Not added to `docs/adr/README.md`, which has uncommitted edits that are not part of this work.

### Phase 2 - Seam

- `src/plugins/types.ts` (`StarGatePlugin`), `src/plugins/registry.ts` (`createPluginRegistry`), `src/plugins/builtin.ts` (only file naming a plugin).
- `src/specialists/code/catalog.ts` replaces `enrichers/registry.ts`: core enrichers + plugin contributions.
- `CodeSpecialist` takes a `catalog`, warns once per unknown enricher / profile id, exposes `parseFingerprint`.
- `config.plugins` (default `["alora"]`) via `src/domain/plugin-selection.ts`.

### Phase 3 - Move alora code

- `src/plugins/alora/`: `enrichers/`, `profile.ts`, `cli/alora-defaults.ts`, `cli/alora-product-template.ts`, `cli/init-template.ts`, `index.ts`.
- `init` runs plugin templates through `src/adapters/cli/init-template.ts`; existing contracts are read generically (`indexNowUnitsFromDiscovery`, `primaryUnitPath`).
- `domain/code-profile.ts` takes a `folderProfile` dependency; no hard-coded `alora-plus`.
- `doctor` gains a `plugins` check; `main.ts` gains `plugins list|enable|disable`.
- Tests: `test/plugins/alora/` (wizard, defaults, enrichers, plugin wiring); generic assertions stayed in `test/unit/`.

### Phase 4 - Index consistency

`parse_fingerprint:code` in `meta`. On mismatch: stderr warning, full code pass, `pruneSourceOutside` for paths no longer produced. Legacy indexes record the value without a re-parse. Test: `test/plugins/alora/plugin.test.ts` (enable → index → disable → index: alora edges and `.cs` symbols gone).

### Phase 5 - Degradation and docs

- Unknown / throwing plugins are skipped with a warning; `doctor` reports them; the MCP server still starts (registry test with a throwing loader).
- A discovery unit with `codeProfile: 'alora'` while the plugin is off logs the profile and the repo path.
- Docs: README (install commands, delegate-to-agent prompt, plugins), `guides/code-enrichers.md`, `guides/install-from-scratch.md`, `CONTINUITY.md`, path fixes in design docs and ADR-0053.

### Phase 6 - Verification

`npm run build`, `npm test`, `npm run pack:smoke`, `stargate-sdd plugins list`, `stargate-sdd doctor`, typecheck of `src` + `test` with `--noUnusedLocals`.

### Phase 7 - Dead code and zombie tests

Inventory: `tsc --noUnusedLocals` over `src` + `test`, `knip` (exports, files, test-only exports), greps for compat / legacy / deprecated, skipped tests, duplicate tests, unreferenced fixtures.

Removed:

- `CodeSpecialist` `string[]` back-compat constructor (no callers).
- `SearchHit` deprecated alias (renamed to `RankedHit`).
- `IndexNotFoundError` (unreferenced), unused `backfillDangling` statement, unused `limit` local, barrel re-exports in `parsers/index.ts` and `infrastructure/utils.ts`.
- Duplicated `STARGATE_WATCH` parsing: `loadConfig` now uses `parseWatchEnabledEnv` / `parseWatchDebounceMsEnv`, moved from the watcher to `domain/config.ts`.
- Test doubles in production files (`MockTranslateProvider`, `InMemoryTelemetrySink`) moved to `test/helpers.ts`.
- Absorbed by the seam: `selectionFromDiscoveryConfig`, `defaultCodeProfileForFolder`, `shouldSeedAloraDefaults` (now generic `shouldSeedDefaults`), `shouldOfferAloraTemplate({ force })`, `--alora-template` flags.
- Tests: a test that only exercised a test double, a duplicate of `claude-hooks-setup` coverage, the `force` test absorbed by `--no-template`, dead config keys (`embeddingsEnabled`, `workspaceRoot`) passed to `loadConfig`, unused imports / locals, two latent type errors.
- 24 orphaned `dist/` outputs (new `scripts/prune-dist.mjs`).

Kept on purpose (DEFER or contract): `DormantRemoteEmbeddingProvider` (unwired, fails closed; messIA is permanently deprecated — ADR-0060 — and composition always builds Ollama), the ignored legacy `mode` input on MCP tools (schema for old clients), `@deprecated semantic` on `RetrievalOptions` (still read), test-seam cache resets.

Result: 63 files / 442 tests passed (433 baseline − 4 removed or absorbed + 13 new).

### Phase 8 - Separate install (deferred, needs approval)

Own package (`stargate-sdd-alora`) with a peer dependency on the core and an `exports` entry for the contract; `builtin.ts` would load it by name. Needs a decision on versioning, exports and publishing. Do not publish.

## Follow-ups

- Callers outside this repo (alora-method skills, template repo) that pass `--alora-template` must use `--template alora`.
- Operator smoke: plugin off and on in VS Code + Claude Code; then archive ADR-0058.
- Add ADR-0058 to `docs/adr/README.md` once its pending edits are settled.
