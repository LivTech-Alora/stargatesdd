# Code enrichers

StarGate-SDD has three relevant extension levels:

- A **specialist** owns an indexing and search vertical. `CodeSpecialist` discovers source files, performs structural parsing, and produces code artifacts and edges.
- An **enricher** is an optional, in-repository extension of `CodeSpecialist`. It runs after structural parsing and may add domain symbols or edges through the `CodeEnricher` contract.
- A **pass** is an internal implementation detail of a complex enricher. Alora uses separate MVC5, SQL, Ninject, and JavaScript-action passes; passes are not registered directly.

Enrichers augment the existing code specialist. They do not replace it and do not add MCP tools.

## Enable an enricher

The code profile is resolved **per indexed repo** ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)):

1. `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` (explicit, global) win.
2. Otherwise the `codeProfile` of the `discovery.json` unit that declares the repo.
3. Otherwise `alora` when the repo folder is named `alora-plus`.
4. Otherwise defaults.

The `alora` profile enables its required languages and the `alora` enricher. To set it for a repo with another folder name, declare it in `discovery.json`:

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

## Add an in-repository enricher

1. Add `src/specialists/code/enrichers/<id>/index.ts`.
2. Implement `CodeEnricher` from `enrichers/types.ts`.
3. Register its factory in `enrichers/registry.ts`.
4. Add a focused test that configures `CodeSpecialist` with the language and enricher id.

`csharp-attributes` is the minimal example: when explicitly enabled, it adds an `annotated-with` edge from a C# symbol carrying `[Obsolete]` to `System.ObsoleteAttribute`.

## Extension path (supported vs deferred)

**Supported:** in-repository registry (`enrichers/registry.ts`). That is the only extension path to use for new product enrichers today.

**Deferred:** external / dynamic plugin loading (npm package, loose file outside this repo, filesystem discovery). Do not implement a plugin system yet. Open a future ADR only when a second real product needs enrichers that cannot live in this repository. Until then, keep the surface lean and register new enrichers in-repo.

## Alora SQL pass (precision notes)

The Alora SQL pass prefers AST call-sites on **C#** (`CommandSolver`, `Execute*`, `SqlCommand`, …) plus string literals. For **VB.NET** (`languageId === 'vbnet'`, classic mounts), the same pass uses regex API-first on method/function bodies (`New SqlCommand("…")`, execute helpers with a string arg) plus the shared weak body scan — no tree-sitter VB WASM. Confidence becomes:

- **`calls-sql-strong` (API-first):** known execute API + SQL-looking string literal (`[dbo].[…]`, `dbo.…`, or underscore SQL object names) — including `RPT_*`, bare names like `Payer_Delete`, and `SP_*` at that site
- **`calls-sql-strong` (prefix):** `PRC_*` / `FN_*` / `RPT_*` (also on the weak body path)
- **`calls-sql`:** reserved for non-API paths that are not strong-by-prefix (rare after API-first)

The weak body path only accepts `PRC_*` / `FN_*` / `RPT_*`, strips C# `//` / `/* */` (and VB `'` / `Rem` on the text API path) comments first, rejects constraint-style prefixes (`FK_`, `PK_`, …), and **skips `SP_*`** (ambiguous vs SQL Server `sp_*`; execute-API / `SqlCommand("…")` sites still get strong via API-first). Edges stay dangling by `target_name`; the enricher never opens `aloradatabase` (or any second DB).

MVC5 / EF6 / Ninject passes remain **C#-only**. Out of scope for this pass: edge evidence JSON, multi-repo reconcile, and `search_global`. Weak-body `SP_*` acceptance is deferred.
