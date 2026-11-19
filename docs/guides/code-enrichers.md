# Code enrichers

StarGate-SDD has three relevant extension levels:

- A **specialist** owns an indexing and search vertical. `CodeSpecialist` discovers source files, performs structural parsing, and produces code artifacts and edges.
- An **enricher** is an optional, in-repository extension of `CodeSpecialist`. It runs after structural parsing and may add domain symbols or edges through the `CodeEnricher` contract.
- A **pass** is an internal implementation detail of a complex enricher. Alora uses separate MVC5, SQL, Ninject, and JavaScript-action passes; passes are not registered directly.
- A **plugin** ([ADR-0058](../adr/0058-optional-alora-plugin.md)) bundles domain enrichers, code profiles, folder hints and an optional `init` template. Generic enrichers (`csharp-attributes`) live in the core; domain ones (`alora`) live in a plugin under `src/plugins/<id>/`.

Enrichers augment the existing code specialist. They do not replace it and do not add MCP tools.

## Enable an enricher

The code profile is resolved **per indexed repo** ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)):

1. `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` (explicit, global) win.
2. Otherwise the `codeProfile` of the `discovery.json` unit that declares the repo.
3. Otherwise the folder hint of an enabled plugin (the `alora` plugin maps `alora-plus` → `alora`).
4. Otherwise defaults.

Profiles and domain enrichers exist only while their plugin is enabled (`stargate-sdd plugins list`). An unknown profile or enricher id is logged once to stderr and skipped. The `alora` profile enables its required languages and the `alora` enricher. To set it for a repo with another folder name, declare it in `discovery.json`:

```json
{ "id": "plus", "path": "../alora-plus-fork", "specialists": ["code", "text"], "codeProfile": "alora" }
```

For direct selection, enable both the language and enricher:

```powershell
$env:STARGATE_CODE_LANGUAGES = "csharp"
$env:STARGATE_CODE_ENRICHERS = "csharp-attributes"
```

The equivalent configuration shape is:

```json
{
  "code": {
    "languages": ["csharp"],
    "enrichers": ["csharp-attributes"]
  }
}
```

Explicit `languages` or `enrichers` replace profile defaults. Enabling an enricher does not implicitly enable its languages.

## Add an enricher

Generic (useful for any repo):

1. Add `src/specialists/code/enrichers/<id>/index.ts` implementing `CodeEnricher` from `enrichers/types.ts`.
2. Register its factory in `CORE_ENRICHERS` (`src/specialists/code/catalog.ts`).
3. Add a focused test that configures `CodeSpecialist` with the language and enricher id.

Domain-specific: add it to a plugin instead.

1. Put the code under `src/plugins/<plugin>/enrichers/` and list the factory in the plugin's `enrichers` (see `src/plugins/alora/index.ts`).
2. For a new plugin, export a `StarGatePlugin` (`src/plugins/types.ts`) and add one line to `BUILTIN_PLUGINS` in `src/plugins/builtin.ts`.
3. Put its tests under `test/plugins/<plugin>/`.

Changing which enrichers run for a repo changes its parse fingerprint; the next index re-parses every file of that repo once.

`csharp-attributes` is the minimal example: when explicitly enabled, it adds an `annotated-with` edge from a C# symbol carrying `[Obsolete]` to `System.ObsoleteAttribute`.

## Extension path (supported vs deferred)

**Supported:** core enrichers in `catalog.ts`, and plugins that ship inside this package (`src/plugins/builtin.ts`), switched on or off per machine with `stargate-sdd plugins` ([ADR-0058](../adr/0058-optional-alora-plugin.md)).

**Deferred:** plugins installed as separate npm packages or loaded from loose files. ADR-0058 keeps the contract ready for that, but it needs its own decision (versioning, exports, publishing).

## Alora SQL pass (precision notes)

The Alora SQL pass prefers AST call-sites on **C#** (`CommandSolver`, `Execute*`, `SqlCommand`, …) plus string literals. For **VB.NET** (`languageId === 'vbnet'`) in the indexed tree, the same pass uses regex API-first on method/function bodies (`New SqlCommand("…")`, execute helpers with a string arg) plus the shared weak body scan — no tree-sitter VB WASM. Confidence becomes:

- **`calls-sql-strong` (API-first):** known execute API + SQL-looking string literal (`[dbo].[…]`, `dbo.…`, or underscore SQL object names) — including `RPT_*`, bare names like `Payer_Delete`, and `SP_*` at that site
- **`calls-sql-strong` (prefix):** `PRC_*` / `FN_*` / `RPT_*` (also on the weak body path)
- **`calls-sql`:** reserved for non-API paths that are not strong-by-prefix (rare after API-first)

The weak body path only accepts `PRC_*` / `FN_*` / `RPT_*`, strips C# `//` / `/* */` (and VB `'` / `Rem` on the text API path) comments first, rejects constraint-style prefixes (`FK_`, `PK_`, …), and **skips `SP_*`** (ambiguous vs SQL Server `sp_*`; execute-API / `SqlCommand("…")` sites still get strong via API-first). Edges stay dangling by `target_name`; the enricher never opens `aloradatabase` (or any second DB).

MVC5 / EF6 / Ninject passes remain **C#-only**. Out of scope for this pass: edge evidence JSON, multi-repo reconcile, and `search_global`. Weak-body `SP_*` acceptance is deferred.
