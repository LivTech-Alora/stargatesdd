# Architecture start point — indexing & per-module search

> **Archive / independence note:** Copied into StarGate-SDD for historical
> research context. StarGate-SDD is a **standalone** package — this file is
> **not** runtime SoT and does not imply a dependency on any other product.
> Paths and collection names below describe the *research baseline* that
> motivated the remake; live behavior lives in StarGate-SDD `src/`.

Research baseline for a clean-room / SOLID refactor of the **indexing** and
**per-collection search** surfaces. This document describes how each module
works today, which files matter, and where to cut CLI / LLM coupling.

| Field | Value |
| ----- | ----- |
| Status | Research baseline (not normative SoT for runtime behavior) |
| Scope | **Code**, **Database**, **UI**, **Docs**, **Text** |
| Out of scope | Flows, Skills graph, SDD, `smart_search`, gate fan-out, policy learning |
| Companion docs | [`design/search-module-architecture.md`](./design/search-module-architecture.md), [`design/parsers-design.md`](./design/parsers-design.md), [`guides/code-ui-modules.md`](./guides/code-ui-modules.md) |

---

## 1. Goals of this document

1. Make each module’s **entry → process → output** flow explicit.
2. List **relevant source files** for research (no unified routers).
3. Describe **embedding orchestration** and **real-time / trigger** paths.
4. Specify a **decoupled LLM stub** so generative calls are replaceable later.
5. Ignore product adapters (CLI commands, MCP wire names) except as *optional
   entry points* that eventually call the same library APIs.

---

## 2. Shared graph-index pipeline (Code / Database / UI / Docs)

These four modules share one write path. Text does **not**.

```
Collector(projectRoot, config)
  → [{ artifact, edges }, ...]
    → writeGraph(db, records)     // wipe+rebuild or upsert semantics
      → optional enrich (LLM)     // see §3 stub
      → optional edge extract     // see §3 stub
      → buildEmbeddings(dirtyIds) // see §4
        → SQLite DB + FTS5 triggers
```

| Stage | Responsibility | Primary code |
| ----- | -------------- | ------------ |
| Collect | Walk roots, filter filetypes, parse → records | Per-module collector |
| Write graph | Upsert `artifacts`, rewrite `edges`, track `dirtyIds` | `indexer/index.js` → `writeGraph` |
| Enrich | NL descriptions / tags (optional) | `lib/enrich.js` |
| Inferred edges | LLM proposes relations (optional, config `edges.extractMode`) | `lib/enrich.js` / edge extract helpers |
| Embeddings | Vectors for dirty artifacts + centroid | `lib/embeddings.js` |
| Persist | One SQLite file per collection (Docs: one per source) | `schema.sql`, `lib/db.js` |

**Storage schema (graph collections):** `schema.sql`

- `artifacts` — indexed nodes
- `edges` — explicit (+ optional inferred) relations
- `embeddings` — one vector per artifact
- `artifacts_fts` — FTS5 mirror kept in sync by **SQLite triggers**
- `embedding_queue` — deferred embedding work (also used by write-on-demand collections; graph reindex usually embeds inline)
- `meta` — `last_index`, project root, etc.

**Generic orchestrator:** `indexCollection(collId, …)` and `runIndex({ collect, dbFile, collId, semantic, … })` in `indexer/index.js`.

### 2.1 Research abstraction (target ports)

For a future clean project, treat the shared pipeline as ports:

```
ICollector.collect(ctx) → ArtifactRecord[]
IGraphStore.write(records) → { dirtyIds }
IEmbedder.embed(texts[]) → vectors[]
ILexicalIndex.search(query) → hits[]   // FTS
ISemanticIndex.search(qvec) → hits[]
IGenerator.askToLLM(promptText) → string   // §3
```

Do **not** pull `smart_search`, gate routing, or cross-collection merge into
those ports.

---

## 3. LLM decoupling — stub contract

Today generative work goes through `lib/llm/generate-text.js` → Ollama (and
related) backends. For research / clean-room design, **replace every generative
call** with this stub (identity mock):

```js
/**
 * Stub generative LLM. Future: wire to a real provider.
 * Embeddings stay on a separate IEmbedder port — do not fold them into this.
 *
 * @param {string} promptText
 * @returns {string} echo of the prompt (mock)
 */
function askToLLM(promptText) {
  return promptText;
}
```

### 3.1 Call sites to remap to `askToLLM` (generative only)

| Concern | Current entry | Module impact |
| ------- | ------------- | ------------- |
| Batch enrich at index time | `enrichArtifacts` in `lib/enrich.js` | Code / DB / UI / Docs when `*.enrich.mode !== 'off'` |
| Undocumented code symbols | `enrichCodeSymbolsWithoutDocs` | Code |
| On-demand describe | `describeSymbol` / `describeObject` / `describeComponent` | Code / DB / UI |
| Inferred edge extraction | `extractEdgesFromText` (from `runIndex`) | Any graph collection with `edges.extractMode` |
| Expert deep-search expand/rerank | `expandAndRerank` in `lib/search-expert.js` | Docs / Code (`*_search_expert`) |

**Out of this stub:** embedding model calls (`embedText`, `createEmbedder`,
`buildEmbeddings`). Those are a separate **Embedder** port, not generative LLM.

**Out of this stub:** CLI and MCP transport. Index/search libraries should not
import `bin/` or speak MCP; adapters call libraries.

---

## 4. Embedding orchestration (shared)

Applies to Code, Database, UI, Docs when `semantic === true` and
`config.search.fallbackToSemantic` is enabled during `runIndex`.

```
writeGraph → dirtyIds
  → selectDirtyCandidates(db, dirtyIds, config)   // model/dim space checks
  → embedArtifacts(db, ids, config, embedder)
       batches texts from artifact rows
       calls embedder (today: Ollama embedding model)
       upserts embeddings table
  → computeCentroid(db, config)                  // routing centroid meta
```

| Piece | File |
| ----- | ---- |
| Dirty selection + full build | `indexer/index.js` → `buildEmbeddings` |
| Batch embed core | `lib/embeddings.js` → `embedArtifacts`, `upsertEmbeddingText` |
| Query-time embed (search) | `src/search/infrastructure/semantic/query-embed.js` |
| Semantic strategy | `src/search/infrastructure/semantic/embedding-semantic-search.js` |
| Embedder factory | `lib/llm/factory.js` → `createEmbedder` |
| Space mismatch guard | `EmbeddingSpaceMismatchError` in `lib/embeddings.js` |

**Incremental (Code watch only):** `lib/watch.js` → `refreshEmbeddings` for
`dirtyIds` from a single-file reconcile, then debounced `computeCentroid`.

**Research note:** keep Embedder injectable; tests should run lexical-only
without a live model.

---

## 5. Module: Code

### 5.1 What it indexes

Structural symbol graph: functions, classes, methods, files, etc., plus
call / heritage / SQL-link style edges (parser-dependent).

### 5.2 Entry → process → output

```mermaid
flowchart LR
  A[Entry: indexCollection code / runCodeIndex] --> B[collectCode]
  B --> C[Walk code.roots]
  C --> D{ext → language?}
  D -->|tree-sitter| E[parseCode + .scm queries]
  D -->|custom| F[razor / xml / vbnet parsers]
  E --> G[ArtifactRecord + edges]
  F --> G
  G --> H[writeGraph]
  H --> I[optional enrich / askToLLM]
  I --> J[buildEmbeddings]
  J --> K[(skills-graph-code.db)]
```

| Phase | Detail |
| ----- | ------ |
| **Entry** | Library: `runCodeIndex` / `indexCollection('code', …)`. Triggers: explicit reindex API; MCP boot resume via `pendingCollections`; optional `watchCode`. |
| **Process** | Walk roots → map extension → language → parse → records. Skip ignore dirs, `.min.js`, generated asset regexes. |
| **Output** | SQLite at `code.db` / `.skills-graph/skills-graph-code.db` (`codeDbPath`). Artifacts + edges + FTS + embeddings. |

### 5.3 Filetype / language map

Configured by `config.code.languages` (default: js/ts/csharp/vbnet/razor/xml).
Registry: `indexer/parsers/code/languages.js`.

| Language | Extensions | Parser |
| -------- | ---------- | ------ |
| javascript | `.js` `.jsx` `.mjs` `.cjs` | tree-sitter + `javascript.scm` |
| typescript | `.ts` `.mts` `.cts` | tree-sitter + `typescript.scm` |
| tsx | `.tsx` | tree-sitter + `typescript.scm` |
| csharp | `.cs` | tree-sitter + `csharp.scm` |
| vbnet | `.vb` | custom `custom/vbnet.js` |
| html / css | `.html` `.htm` / `.css` | tree-sitter (opt-in) |
| razor | `.cshtml` | custom `custom/razor.js` |
| xml | `.xml` `.csproj` `.vbproj` `.fsproj` `.props` `.targets` `.config` | custom `custom/xml.js` |

### 5.4 Search (module-local)

| Step | Detail |
| ---- | ------ |
| Entry | `searchCode` / `searchCodeExpert` in `lib/code-search.js` |
| Process | Resolve DB → optional intent→semantic mode → `createSearchStack` → FTS ± embedding ± fusion; expert path uses `expandAndRerank` (**map to `askToLLM`**) |
| Output | Ranked symbol hits (`ok`, `results`, `usage`) |

Neighbors / explore / impact live beside search but are graph navigation, not
cross-collection routing:

- `querier/search.js` → `neighbors`
- `lib/code-explore.js`

### 5.5 Real-time

| Mechanism | Behavior |
| --------- | -------- |
| `config.code.watch === true` | MCP starts `watchCode` (`lib/watch.js`, chokidar) |
| On add/change | Parse one file → `reconcileFile` → queue embedding refresh |
| On unlink | `reconcileUnlink` |
| Debounce | Centroid recompute (~400 ms) |

### 5.6 Research files (Code)

```
indexer/index.js                    # runCodeIndex, indexCollection, writeGraph, buildEmbeddings
indexer/parsers/code/index.js       # collectCode
indexer/parsers/code/languages.js
indexer/parsers/code/tree-sitter-loader.js
indexer/parsers/code/queries/*.scm
indexer/parsers/code/custom/{razor,xml,vbnet}.js
lib/watch.js                        # incremental reconcile + embeddings
lib/code-search.js
lib/code-explore.js
lib/enrich.js                       # describeSymbol, enrichCodeSymbolsWithoutDocs
lib/search-expert.js                # expert path (LLM)
lib/embeddings.js
lib/db.js / schema.sql
lib/config.js / lib/config/merge.js # code.roots, languages, enrich, watch
src/search/composition/create-search-stack.js
src/search/infrastructure/lexical/sqlite-fts-search.js
src/search/infrastructure/semantic/*
lib/search/collection-search.js
mcp/tools/code.js                   # adapter only (thin)
mcp/tools/code-search-handlers.js
mcp/tools/code-graph-handlers.js    # reindex/status bodies
```

---

## 6. Module: Database

### 6.1 What it indexes

SQL Server / SSDT schema objects and dependency edges (FK, FROM/JOIN, EXEC).

### 6.2 Entry → process → output

```mermaid
flowchart LR
  A[Entry: runDbIndex / indexCollection database] --> B[collectDb]
  B --> C[discoverDatabaseProjects .sqlproj]
  C --> D[parseDatabaseProject .sql]
  D --> E[parseSqlObject regex T-SQL]
  E --> F[writeGraph]
  F --> G[optional enrich askToLLM]
  G --> H[buildEmbeddings]
  H --> I[(skills-graph-database.db)]
```

| Phase | Detail |
| ----- | ------ |
| **Entry** | `runDbIndex` / `indexCollection('database', …)`. |
| **Process** | For each `database.roots`: find `.sqlproj` → walk project dir → `.sql` files not under `scripts|snapshots|security|bin|obj` → regex header `CREATE …` → artifact + dep edges. |
| **Output** | `.skills-graph/skills-graph-database.db` (`dbGraphPath`). |

**Object kinds:** `table`, `view`, `procedure`, `function`, `type`, `trigger`, `synonym` (`KIND_TO_TYPE` in `lib/sqlparser.js`).

**Parser:** custom T-SQL regex — **not** tree-sitter (`lib/sqlparser.js`).

### 6.3 Search (module-local)

| Step | Detail |
| ---- | ------ |
| Entry | Direct `search(projectRoot, query, config, { dbFile: dbGraphPath, … })` via `querier/search.js` (same stack as other graph DBs) |
| Process | Lexical FTS ± semantic ± fusion; optional `type` / `source` filters |
| Output | Ranked SQL object hits |
| Neighbors | `neighbors(...)` for dependency impact |
| Describe | `describeObject` → **`askToLLM` stub target** |

No dedicated `lib/db-search.js`; the MCP handler is a thin adapter over the
shared search stack pointed at the database DB file.

### 6.4 Real-time

No file watcher today. Refresh = full `runDbIndex`.

### 6.5 Research files (Database)

```
indexer/index.js                 # collectDb, runDbIndex
lib/sqlparser.js                 # discover + parse
lib/enrich.js                    # describeObject, enrichArtifacts
lib/embeddings.js
querier/search.js                # search + neighbors facade
src/search/**                    # lexical/semantic/fusion (single-DB use)
schema.sql / lib/db.js
lib/config/merge.js              # database.roots, enrich
mcp/tools/database.js            # adapter only
```

---

## 7. Module: UI

### 7.1 What it indexes

Design-system oriented artifacts: `ds-*` components, styleguide sections,
stylesheets, code snippets from `index.html`, plus loose `.hbs` / `.cshtml`
inventory under known folders.

### 7.2 Entry → process → output

```mermaid
flowchart LR
  A[Entry: indexCollection ui] --> B[collectUI]
  B --> C[Per ui.roots]
  C --> D[scan .hbs / Views .cshtml]
  C --> E[Parse index.html regex]
  E --> F[sections / ds-* / snippets / CSS links]
  D --> G[records]
  F --> G
  G --> H[writeGraph → enrich? → embeddings]
  H --> I[(skills-graph-ui.db)]
```

| Phase | Detail |
| ----- | ------ |
| **Entry** | `indexCollection('ui', …)` (UI reindex body calls this). |
| **Process** | Custom HTML regex + directory scans; exclusion regexes (`ui.exclude` or defaults for minified/bundles). |
| **Output** | `.skills-graph/skills-graph-ui.db` (`uiDbPath`). |

**Parser:** custom regex in `indexer/parsers/ui/index.js` — **not** tree-sitter.
(Note: `.cshtml` can also appear in the **Code** collection via razor parser when
indexing app roots; UI collection treats Views as styleguide/inventory nodes.)

### 7.3 Search (module-local)

| Step | Detail |
| ---- | ------ |
| Entry | `search(..., { dbFile: uiDbPath })` |
| Process | Shared FTS ± semantic ± fusion |
| Extra | `ui_ds_find`-style filter to `ds-*` names (adapter logic in `mcp/tools/ui.js`) |
| Describe | `describeComponent` → **`askToLLM`** |
| Export | `lib/ui-export.js` (serialize indexed UI set) |

### 7.4 Real-time

`config.ui.watch` exists in defaults (`lib/config/merge.js`) but **there is no
`watchUi` implementation** today. Only Code has chokidar reconcile. Treat UI
watch as a documented config aspirational flag for the refactor.

### 7.5 Research files (UI)

```
indexer/parsers/ui/index.js
indexer/index.js                 # indexCollection('ui')
lib/ui-export.js
lib/enrich.js                    # describeComponent
querier/search.js
src/search/**
schema.sql / lib/db.js
lib/config/merge.js              # ui.roots, exclude, enrich, watch
docs/guides/ui-exclusions.md
mcp/tools/ui.js                  # adapter only
```

---

## 8. Module: Docs

### 8.1 What it indexes

Documentation corpora (markdown-like + optional PDF→Markdown), one graph DB
**per doc source**.

### 8.2 Entry → process → output

```mermaid
flowchart LR
  A[Entry: runDocsIndex] --> B[resolveDocSources]
  B --> C[Per source]
  C --> D[collectDocs / collectDocsRoot]
  D --> E{filetype}
  E -->|md mdc feature mmd txt| F[splitFrontmatter]
  E -->|pdf| G[PDF→Markdown then frontmatter]
  F --> H[refs → edges]
  G --> H
  H --> I[writeGraph → enrich? → embeddings]
  I --> J[source/.skills-graph/skills-graph-docs.db]
```

| Phase | Detail |
| ----- | ------ |
| **Entry** | `runDocsIndex({ source? })` — all sources or one. |
| **Process** | Globs (`docs.globs`; defaults include `**/*.md`, `**/*.mdc`, `**/*.feature`, `**/*.mmd`). PDF via DocMarrow (+ markitdown fallback). Extract markdown references as edges. |
| **Output** | Per-source DB under that source’s tree (or configured path). |

**Parser:** `indexer/parser.js` (`collectDocsRoot`, `splitFrontmatter`,
`parseDocGlobs`); PDF helper `indexer/parsers/docs-pdf.js`.

### 8.3 Search (module-local)

| Step | Detail |
| ---- | ------ |
| Entry | `searchDocs` / `searchDocsExpert` in `lib/docs-search.js` |
| Process | Source picker / single-source / federation across indexed sources (`lib/docs-federation.js`). Shared query embedding reused across sources. Expert → `expandAndRerank` (**`askToLLM`**). |
| Output | Ranked doc hits or picker payload |

Federation merges **docs sources only** — not cross-collection smart search.

### 8.4 Real-time

No watcher. Refresh = `runDocsIndex` (optionally per `source`).

### 8.5 Research files (Docs)

```
indexer/index.js                 # collectDocs, runDocsIndex, indexDocSource
indexer/parser.js                # collectDocsRoot, frontmatter, refs
indexer/parsers/docs-pdf.js
lib/docs-search.js
lib/docs-federation.js
lib/config/docs-sources.js
lib/enrich.js                    # if docs.enrich enabled
lib/search-expert.js
lib/embeddings.js
src/search/**
lib/search/collection-search.js
mcp/tools/docs.js                # adapter only
```

---

## 9. Module: Text

### 9.1 What it indexes

Flat full-text index of files under a folder/repo. **No graph, no edges, no
embeddings.** Separate schema.

### 9.2 Entry → process → output

```mermaid
flowchart LR
  A[Entry: resolveTextSearch / ensureTextIndexesForWorkspace] --> B{indexed?}
  B -->|add / workspace auto| C[register catalog searchInFolder]
  C --> D[buildTextIndex]
  B -->|reindex| D
  D --> E[Walk files skip binary/ignore dirs]
  E --> F[FTS5 insert]
  F --> G[(repo/.skills-graph/search-in-folder.db)]
  H[Entry: searchTextIndex] --> I[FTS5 MATCH]
  I --> J[path + snippet hits]
```

| Phase | Detail |
| ----- | ------ |
| **Entry** | `resolveTextSearch(path, { add, reindex })`, `ensureTextIndexesForWorkspace`, `buildTextIndex`. |
| **Process** | Walk tree; skip ignore dirs; skip probable binaries / files &gt; ~2MB; store path + content in FTS5. |
| **Output** | `<repo>/.skills-graph/search-in-folder.db` (`schema-text-index.sql`). |

**Parser:** none (raw text). Not in `lib/collections.js`.

### 9.3 Search (module-local)

| Step | Detail |
| ---- | ------ |
| Entry | `searchTextIndex(repoPath, query, { limit })` |
| Process | SQLite FTS5 only |
| Output | Lexical file hits |

### 9.4 Real-time

No chokidar. Incremental path = call `buildTextIndex` again (`reindex: true` on
search resolve, or workspace ensure). Catalog opt-in: `searchInFolder: true`.

### 9.5 Research files (Text)

```
lib/text-index.js
schema-text-index.sql
lib/workspace/workspace-scope.js   # which paths are in-scope
mcp/tools/cross.js                 # text_search adapter only (ignore other tools in that file for this research)
```

---

## 10. Triggers & hooks that start indexing

Decouple *who fires* from *what runs*. Below are process triggers observed in
the current codebase (adapters named only so research can find them).

### 10.1 Explicit full / collection rebuild

| Trigger | Effect |
| ------- | ------ |
| Unified reindex API with `collection` set | Dispatches to `runCodeIndex` / `runDbIndex` / `runDocsIndex` / `indexCollection('ui')` bodies |
| Unified reindex with no collection | Rebuilds every **enabled** graph collection (includes surfaces outside this doc’s scope) |
| Library direct call | Same `run*` / `indexCollection` functions |

Bodies: `mcp/tools/status-reindex.js` → per-module `*ReindexBody` in
`code-graph-handlers.js`, `database.js`, `docs.js`, `ui.js`.

### 10.2 Startup / resume

| Trigger | Effect | File |
| ------- | ------ | ---- |
| MCP server connect | `completeIndexingIfNeeded` if `skillsGraph.pendingCollections` non-empty | `mcp/server.js` |
| MCP server connect | `startCodeWatchIfEnabled` if `code.enabled && code.watch` | `mcp/server.js` → `lib/watch.js` |
| Workspace setup | `ensureTextIndexesForWorkspace` for scoped repos | `lib/text-index.js` (called from setup adapter) |

### 10.3 File-system real-time (Code only)

| Trigger | Effect |
| ------- | ------ |
| chokidar add/change on watched code roots | Parse → `reconcileFile` → pending embedding ids → debounced centroid |
| chokidar unlink | `reconcileUnlink` |

### 10.4 Search-time index build (Text only)

| Trigger | Effect |
| ------- | ------ |
| Text search with `add: true` (after confirm for out-of-workspace paths) | Register catalog + `buildTextIndex` |
| Text search with `reindex: true` | Rebuild FTS for ancestor repo |
| Path already in workspace / catalog with `searchInFolder` | Auto-build without confirm |

### 10.5 SQLite-internal triggers (all graph DBs)

| Trigger | Effect |
| ------- | ------ |
| `AFTER INSERT/UPDATE/DELETE ON artifacts` | Keep `artifacts_fts` synchronized (`schema.sql`) |

These are **storage** triggers, not product hooks.

### 10.6 Config-gated post-write hooks (inside `runIndex`)

| Config | Effect |
| ------ | ------ |
| `*.enrich.mode` in `{index,on-demand,…}` and ≠ `off` | Batch enrich during index (`askToLLM` target) |
| `edges.extractMode` ≠ `off` | LLM edge extraction after `writeGraph` |
| `semantic` + `search.fallbackToSemantic` | `buildEmbeddings` for dirty artifacts |

### 10.7 Not implemented / do not assume

| Flag / idea | Reality today |
| ----------- | ------------- |
| `ui.watch` | Config default exists; **no watcher module** |
| Database / Docs watchers | None |
| Text folder watcher | None |

---

## 11. Shared search stack (single-collection use only)

Per-module search for Code/Docs/DB/UI ultimately uses the same stack **against
one DB file** (or Docs fan-out across doc sources only):

```
createSearchStack(config).searchService.search(root, query, { dbFile, semantic, … })
  → SqliteFtsSearch
  → EmbeddingSemanticSearch (optional)
  → fusion / mode selection
```

| Layer | Path |
| ----- | ---- |
| Facade | `querier/search.js` |
| Composition | `src/search/composition/create-search-stack.js` |
| Application | `src/search/application/search-service.js` |
| Lexical | `src/search/infrastructure/lexical/sqlite-fts-search.js` |
| Semantic | `src/search/infrastructure/semantic/*` |
| Fusion | `src/search/domain/fusion.js` |

**Do not use for this research:** `smart_search`, `SmartSearchUseCase`,
`LocateUseCase` cross-collection routing, `chooseCollections`, gate
`quick_search` without `collection`, centroid routing across modules.

---

## 12. Suggested refactor seams (research checklist)

1. **One package per module** (Code / Database / UI / Docs / Text) with:
   `collect`, `index`, `search`, optional `describe`, optional `watch`.
2. **Shared kernel:** graph schema writer, FTS, embedder port, `askToLLM` stub.
3. **Adapters last:** MCP / CLI / IDE call kernel APIs; kernel never imports adapters.
4. **Text stays separate:** FTS-only schema; no fake edges.
5. **Preserve filetype registries** as data (`languages.js`, globs, sqlproj rules,
   UI path conventions) — easiest place to grow without touching orchestration.
6. **Prove parity** with existing unit tests under `test/unit/` for parsers,
   watch reconcile, text-index, sqlparser, docs federation.

---

## 13. Quick comparison

| Module | Index type | Store | Selection | Parser | Live update |
| ------ | ---------- | ----- | --------- | ------ | ----------- |
| Code | Symbol graph + FTS ± vectors | `skills-graph-code.db` | ext → language | tree-sitter / custom | chokidar (`code.watch`) |
| Database | Schema graph + FTS ± vectors | `skills-graph-database.db` | `.sqlproj` → `.sql` | T-SQL regex | full reindex only |
| UI | Component graph + FTS ± vectors | `skills-graph-ui.db` | `index.html` + `.hbs` + `.cshtml` | HTML regex / path scan | none (flag only) |
| Docs | Doc graph + FTS ± vectors | per-source `skills-graph-docs.db` | globs (+ pdf) | frontmatter MD (+ PDF→MD) | full reindex only |
| Text | FTS only | `search-in-folder.db` | folder opt-in | none | rebuild on demand |

---

## 14. Stub module sketch (future integration point)

Illustrative only — not present in the repo today:

```js
// research target — generative port
export function askToLLM(promptText) {
  return promptText;
}

// research target — module boundary
export async function indexCode(ctx) { /* collect → writeGraph → embed */ }
export async function searchCode(ctx, query, opts) { /* FTS ± vectors */ }

export async function indexDatabase(ctx) { /* … */ }
export async function searchDatabase(ctx, query, opts) { /* … */ }

export async function indexUi(ctx) { /* … */ }
export async function searchUi(ctx, query, opts) { /* … */ }

export async function indexDocs(ctx) { /* … */ }
export async function searchDocs(ctx, query, opts) { /* … */ }

export async function indexText(ctx) { /* buildTextIndex */ }
export async function searchText(ctx, query, opts) { /* searchTextIndex */ }
```

When generative enrichment is needed:

```js
const summary = askToLLM(buildDescribePrompt(artifact));
// today: generateText(...); tomorrow: provider SDK
```

---

*End of architecture start point. Next research step: pick one module (recommend
**Code** or **Text** as the simplest vertical slice) and draft a SOLID package
boundary against the file lists above.*
