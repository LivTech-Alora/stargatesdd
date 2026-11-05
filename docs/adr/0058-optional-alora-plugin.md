# ADR-0058 — Optional domain plugins; alora moves behind the plugin seam

**Status:** Accepted — implemented in-tree (option 2: plugins ship inside this package)
**Date:** 2026-11-04
**Architect:** NOW — keeps the lexical + graph core generic and keeps alora-plus graph edges (ADR-0026) working. No new MCP tool, no LLM.
**Supersedes:** [ADR-0014](../Archive/adr/0014-enricher-passes-and-inrepo-registry.md) §"no plugin system" (the in-repo enricher registry is replaced by the code catalog + plugin registry below).
**Related:** [ADR-0011](../Archive/adr/0011-languages-enrichers-profiles.md) (profiles / enrichers), [ADR-0026](../Archive/adr/0026-alora-plus-lexical-graph-relations.md) (alora graph edges), [ADR-0048](./0048-interactive-alora-product-setup-index-policies.md) (alora `init` template), [ADR-0057](./0057-user-level-install-cwd-derived-roots.md) (per-repo profile, MCP entries without env).

## Context

Alora knowledge was spread through the core:

- `enrichers/registry.ts` statically imported the alora enricher; `profiles.ts` hard-coded the `alora` profile; `domain/code-profile.ts` mapped the folder name `alora-plus` to it.
- `init` imported the alora wizard directly, had `--alora-template` flags, and even the generic "existing discovery.json" path built an alora selection (`selectionFromDiscoveryConfig`, which forced the primary key `alora-plus` and profile `alora` onto any contract).
- Unknown enricher / profile ids were dropped silently.
- Incremental indexing is keyed by file content hash (`file_state`). Nothing recorded which enrichers built an index, so changing the enricher set left stale edges on every unchanged file, and dropping a language left its symbols forever.

## Decision

### 1. Plugin contract

`src/plugins/types.ts`:

| Field | Purpose |
|-------|---------|
| `id`, `description` | Name used by config and `stargate-sdd plugins` |
| `enrichers` | `id → () => CodeEnricher` |
| `profiles` | `id → { languages, enrichers }` |
| `folderProfiles` | folder basename → profile id (used when no discovery unit declares one) |
| `init` | optional `InitTemplate` (`src/adapters/cli/init-template.ts`): `shouldOffer`, `run` → discovery units + index-now units + `writeArtifacts`, optional `seedDefaults` |

`src/plugins/builtin.ts` is the only core file that names a plugin. `src/plugins/registry.ts` resolves the enabled ids into a `PluginRegistry` (code catalog, folder hint, init templates). The code specialist receives a `CodeCatalog` (`src/specialists/code/catalog.ts`): core enrichers (`csharp-attributes`) plus enabled plugin contributions.

### 2. Alora is the first plugin

`src/plugins/alora/`: `enrichers/` (MVC5, SQL, Ninject, JS actions, EF), `profile.ts`, `cli/` (product template + known-unit defaults, unchanged behavior), `index.ts` (the plugin object). Its tests live in `test/plugins/alora/`.

### 3. Selection

`config.plugins` (default `["alora"]`). Sources, first wins:

1. `STARGATE_PLUGINS` (comma list; empty or `none` = no plugins) — for shells, CI and tests.
2. `~/.stargate/plugins.json` `{ "enabled": [...] }` — the operator switch, written by `stargate-sdd plugins enable|disable <id>`. MCP entries carry no env (ADR-0057), so a file is the only per-machine switch that works for every client.
3. The default.

A malformed file falls back to the default and is reported by `plugins list` and `doctor`.

### 4. Never fail on a plugin

Unknown or failing plugins (a throwing loader) are skipped with a stderr warning and listed by `doctor` (`plugins` check). The MCP server and CLI keep running with the core. Unknown enricher or profile ids are warned once per id and scope (`config` or the repo path), then skipped.

### 5. `init` uses the template seam

`--template <id>` forces a plugin template, `--no-template` skips templates, and without either the first enabled template whose `shouldOffer` matches runs. `--alora-template` / `--no-alora-template` are removed (no backward-compatibility requirement). An existing `discovery.json` is read generically: index-now units are the contract's own units and specialists.

### 6. Index consistency (reindex rule)

Phase 0 finding: the index stored no record of the parse settings, and `writeBatch` only replaces edges of the paths it re-parses.

Rule: each specialist may expose `parseFingerprint(repo)`. The code specialist returns `languages=…;enrichers=…` for that repo. The orchestrator stores it in the `meta` table (`parse_fingerprint:code`). When the stored value differs from the current one, that index run:

- prints `[StarGate] code parse settings changed for <repo> (<old> → <new>); re-parsing all files`;
- re-parses every file for that specialist (a full pass);
- after the full pass, deletes that specialist's artifacts on paths it no longer produced (`pruneSourceOutside`), so symbols of a disabled language go too; edges cascade.

An index without a stored fingerprint (built before this ADR) records the current value without a re-parse. Toggling a plugin therefore needs no manual `--full`: the next watcher or manual index fixes each repo.

## Consequences

- The core builds, runs and tests with `plugins: []`. `grep -ri alora src` outside `src/plugins/alora/` returns only comments, the default list, the builtin catalog line and help text.
- Turning alora off removes the alora-plus graph edges and its C# / VB / Razor / XML languages from repos that relied on the folder hint, after their next index.
- `dist/` is pruned of outputs whose source moved (`scripts/prune-dist.mjs` in `npm run build`), so packs and user installs never ship the old module paths.

## Deferred

- **Separate install (option 3):** an npm package such as `stargate-sdd-alora` with a peer dependency on the core and an `exports` entry for the contract. Needs its own decision on versioning, exports and publishing. The contract above does not change for it; only the loader in `builtin.ts` would.
- Plugin-contributed MCP tools or specialists — not in scope.
