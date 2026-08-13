# Roslyn vs lexical ranking — opportunity analysis

**Status:** Live design note. Neighbors class-seed inbound + lean empty-array fix is **NOW** (no new ADR). Roslyn remains study-only.

**Architect: DEFER — Roslyn.** Product cut is lexical + graph; unique compiler-identity increment still needs a .NET sidecar. Reverse-implements from existing edges closes the class-seed inbound gap without that sidecar. Do not open a Roslyn ADR until experiment B is measured.

**Architect: NOW — hop-1 inbound seed expansion + lean `neighbors: []`.** Live operator bug: `stargate_neighbors` on a concrete C# class (`ReportRepository`) with `direction: "in"` returned count 0 / lean `{"ok":true}` because DI `depends-on` targets `I*` interfaces. Query-time expansion via outbound `implements` uses edges we already store. Experiment B (ranking join) remains a **separate later step**.

**SoT:** StarGate `src/` (this worktree). Roslyn repo `C:\Repo\roslyn` is a candidate library, not a search engine. Alora `C:\Repo\alora-plus` is the primary C# corpus (spot-check only; not modified).

**Hypothesis under test (not assumed true):** Tree-sitter + lexical search + Roslyn compiler-semantic signals → hybrid ranking that improves precision.

**Terminology (mandatory):**

| Phrase in this note | Meaning | Not the same as |
|---------------------|---------|-----------------|
| Compiler-semantic | Roslyn `ISymbol` / `SemanticModel` / FindReferences | Vector / embedding similarity |
| Hybrid ranking (this study) | Lexical BM25 + structural/compiler weights on the same candidate set | Deferred “hybrid/semantic” MCP modes |
| Deferred hybrid/semantic | Ollama embeddings, RRF lexical+vector, `stargate_answer` | This study |

---

## 1. Executive recommendation

**Roslyn: DEFER.** Do not implement Roslyn. Do not open a Roslyn ADR now.

**Neighbors class-seed inbound: NOW (shipped in this branch).** The previous study said DEFER Roslyn because the graph already has edges. That was incomplete: **search does not join the graph**, AND **inbound on a concrete class is empty by graph shape**. Live alora-plus (152k artifacts): `stargate_neighbors` on `ReportRepository` (artifact 7819) with `direction: "in"` returned lean `{"ok":true}` — count 0. Same empty inbound on artifact 68559. ADR-0026 smoke used `IDocumentTypeService`; tests seeded `IDocService`. Interface seeds passed; the class-seed operator case failed.

Fix (no Roslyn, no new edges, no hops rewrite): hop-1 inbound expands the seed through outbound `implements` to those interface artifacts, unions their inbound with the class's direct inbound, and the lean mapper keeps `neighbors: []` / `count: 0`. JS/SQL seeds with no `implements` edges are unchanged.

Decision filter: *Does this improve lexical retrieval or code-graph neighbors for the product cut (no LLM / no messIA)?*

- **Yes, NOW** for class-seed inbound neighbors (existing edges).
- **Yes, in principle** for C# name-collision / overload identity — **not NOW** (Roslyn sidecar).
- **Not NOW for ranking:** search today still never joins the graph (experiment B). That remains a separate later step; this neighbors fix does not implement B.
- **Not REJECT:** compiler identity is still a real increment over name-based edges. It is not required to answer “who injects this class?”

**Bias applied:** DEFER Roslyn unless a cheap, isolated, measurable win exists. The class-seed inbound gap was that cheap win on the **neighbors** path. The remaining cheap ranking win is still **structural re-ranking on existing SQLite artifacts/edges** (experiment B).

---

## 2. What StarGate already has (evidence)

All paths below are StarGate-SDD `src/` unless labeled otherwise.

### 2.1 Lexical ranking (query path)

Operator MCP `stargate_search` **forces `mode: 'lexical'`** (`src/adapters/mcp/server.ts`). Schema enum is `lexical` only (`src/adapters/mcp/tool-definitions.ts`). Product cut ADR-0025 is Implemented.

Code specialist path:

1. `SearchUseCase` (`src/application/search.ts`) → `QueryNormalizer.normalize` (identifier split feeds **`embedText`**, not extra lexical queries; TranslateGemma is DEFER and must stay unused for this study).
2. `CodeSpecialist.searchRankedResult` (`src/specialists/code/code-specialist.ts`) — MCP lexical branch returns FTS hits only; hybrid/semantic fusion in the same file is **wired but operator-unlisted**.
3. `SqliteRetrievalEngine.lexicalSearch` (`src/infrastructure/retrieval/sqlite-retrieval.ts`):
   - SQLite FTS5 `bm25(artifacts_fts)` on `name, description, tags, body, path`.
   - Token query: quoted tokens joined with `OR`.
   - **Exact-name injection** when the full query (or a token ≥ 10 chars) equals `artifacts.name` (`CODE_LEXICAL_RANKING.exactNameBaseScore = 24`).
   - `applyCodeLexicalRanking` (`src/domain/code-lexical-ranking.ts`): vendor/exclude path penalty, path-token boost, **type-level boost** (`class|interface|struct|enum|record|binding` × 1.75) when name equals query.

**There is no query-time tree-sitter pass.** Tree-sitter does not weight hits. Structural type is used only as a ranking hint when the query equals the artifact name.

Experiment B in the reference brief (“tree-sitter structural weighting”) **does not exist today**. Closest existing piece is exact-name + type boost.

### 2.2 Tree-sitter (index-time only)

`parseSource` (`src/specialists/code/parsers/tree-sitter-loader.ts`) parses **one file**. WASM languages include C# (`tree-sitter-c_sharp.wasm` + `queries/csharp.scm`). Custom parsers: VB.NET, Razor (`.cshtml`), XML/csproj.

Per file, tree-sitter produces:

- **Symbols** (definitions): class, interface, struct, enum, method, property, local function, record-as-class. Constructors are **intentionally skipped** (UNIQUE `(path, name, source)` collision with the class).
- **Name-based edges** from captures: `extends` / `implements` (C# `base_list`; `I[A-Z]` → `implements` heuristic), `calls` (invocation / `new`).
- File-level fallback symbol when no named defs.

Body capped at 8000 chars. Incomplete / uncompilable files still parse. **Polyglot is the point.**

Alora profile (`src/specialists/code/profiles.ts`): `javascript, typescript, tsx, csharp, vbnet, razor, xml` + enricher `alora`.

### 2.3 Code graph (ADR-0026 done — do not rebuild)

Schema (`src/infrastructure/sqlite/schema.sql`):

- `artifacts` — name, type, source, path, body, UNIQUE(path, name, source).
- `edges` — `source_id`, nullable `target_id`, `target_name`, `relation`.
- FTS5 content=artifacts. Embeddings table exists (DEFER; unused on MCP search).

Target resolution (`src/infrastructure/sqlite/artifact-store.ts` `resolveUnambiguousArtifactId`): one name → one id; else one preferred structural type (`class|interface|struct|enum|record|binding`); else **dangling `target_name`**. Inbound neighbors match `target_id` **or** dangling name (`queryInboundNeighbors`). **Hop-1 inbound also expands the original seed** through outbound `implements` (typically class → `I*`) and unions inbound of those interfaces — DI callers of the interface answer “who depends on this class?” without `FindImplementations`. Expansion is skipped when `relation` is filtered to anything other than unset / `depends-on` (do not mix DI into a `calls`-only query). Multi-hop (ADR-0028) still expands resolved ids only, hops 1–3; implements expansion runs only at the original seed, not at later BFS hops.

Tree-sitter relations: `extends`, `implements`, `calls`.

Alora enricher relations (`src/specialists/code/enrichers/alora/relations.ts`):

| Relation | Source (StarGate) | Overlap with typical Roslyn APIs |
|----------|-------------------|----------------------------------|
| `implements` / `extends` | C# `base_list` + I-prefix | `INamedTypeSymbol.Interfaces` / `BaseType` |
| `calls` | invocation / object creation **by identifier text** | `SymbolFinder.FindCallersAsync` / FindReferences |
| `depends-on` | ctor `I*` parameters (`mvc5.ts`) | ctor parameter `IParameterSymbol.Type` |
| `interface-binding` | Ninject `Bind<IFoo>().To<Foo>()` regex | none uniquely; wiring is source-pattern |
| `exposes-endpoint` | MVC5 controller/action synthesis | none; domain, not compiler |
| `calls-sql` / `calls-sql-strong` | Alora SQL call-site pass | none |
| `maps-to-table` / `references-entity` / `exposed-by-context` | EF enricher | none (or weak via attributes) |
| `calls-action` | JS/TS → MVC action | **out of Roslyn** |
| `tests` | `*Tests` → subject name | none |

**Graph is not used to re-rank `stargate_search`.** Neighbors are a **separate** MCP tool (`stargate_neighbors`). That is the largest unused lever in the current product cut.

### 2.4 Index cost model (already per-file)

`IndexOrchestrator` (`src/infrastructure/indexing/index-orchestrator.ts`): walk + content hash; dirty paths only; specialist `collect({ changedPaths })`; edge replace on dirty files; unambiguous `target_id` backfill. **No solution-wide compilation.** Warm index stays cheap. Roslyn `MSBuildWorkspace` is the opposite cost shape (solution load, metadata, invalidation of dependents).

### 2.5 StarGate runtime

`package.json`: Node ≥ 20, TypeScript, `web-tree-sitter` + `tree-sitter-wasms`. **Zero `Microsoft.CodeAnalysis` references.** `src/` has **no** `Roslyn` / `SemanticModel` mentions. Child-process use is CLI/VS Code helpers, not a compiler host.

Roslyn cannot be “imported” into this process. Any compiler-semantic path is a **new .NET worker** talking to SQLite (or stdout JSON). That is a subsystem.

### 2.6 Query classification without LLM

`DefaultQueryNormalizer.isIdentifier` already detects camelCase / snake / dotted tokens — and currently expands them only for **embeddings**. Cheap, no-LLM classification for ranking:

- Single PascalCase / `I`-prefixed token → treat as **symbol lookup** (already partially handled by exact-name injection).
- Multi-word prose → stay FTS-dominant (no graph expansion).
- Do **not** turn this into QueryNormalizer-on-search expansion or TranslateGemma.

---

## 3. What Roslyn would add (vs duplication)

Inspected as **public APIs / NuGet packages** in `C:\Repo\roslyn` (MIT). Not a fork.

### 3.1 Reusable packages (prefer these; do not cherry-pick source)

| Package | Role |
|---------|------|
| `Microsoft.CodeAnalysis.CSharp` | `CSharpSyntaxTree` / `CSharpCompilation.Create` / `SemanticModel` |
| `Microsoft.CodeAnalysis.Workspaces` | `AdhocWorkspace`, solution model |
| `Microsoft.CodeAnalysis.CSharp.Workspaces` | C# workspace |
| `Microsoft.CodeAnalysis.Workspaces.MSBuild` | `MSBuildWorkspace.OpenSolutionAsync` / `OpenProjectAsync` |
| `Microsoft.CodeAnalysis.VisualBasic*` | VB only; StarGate already has a custom VB parser — **out of this study’s C# ranking hypothesis** |

**Cherry-pick from `C:\Repo\roslyn` source: REJECT as default.** The repo is the compiler. Size, build, and update cost dwarf any isolatable snippet. License is MIT (`License.txt`) so NuGet reuse is compatible; that is not a reason to vendor compiler internals.

### 3.2 Candidate APIs → signals

| API | Signal | Index vs query | Cost | Failure on incomplete / .NET 4.8 |
|-----|--------|----------------|------|-----------------------------------|
| `CSharpSyntaxTree.ParseText` | Syntax only | File, cheap | Low | Works without sln; **duplicates tree-sitter** |
| `CSharpCompilation.Create` + `GetSemanticModel` | `GetDeclaredSymbol` / `GetSymbolInfo` | Needs metadata refs | Medium–high | Error types / missing symbols without refs |
| `AdhocWorkspace` | In-memory project without MSBuild | Needs you to supply refs | Medium | Same as Compilation.Create |
| `MSBuildWorkspace` | Real project graph, refs from csproj | **Solution-wide** | High (load + RAM) | **Alora risk — see §5** |
| `ISymbol` / `OriginalDefinition` / display string | **Identity across files/overloads** | Index | Low once compilation exists | Garbage if compilation is ErrorType |
| `SymbolFinder.FindReferencesAsync` | Accurate call/use sites | Index, solution | High | Incomplete compilation → missed refs |
| `SymbolFinder.FindCallersAsync` | Callers of a symbol | Index | High | Same |
| `SymbolFinder.FindImplementationsAsync` | Classes implementing an interface **without I-prefix** | Index | Medium–high | Needs type binding |
| Incremental generators | Irrelevant | — | — | Alora MVC5 / net48 does not rely on them for retrieval |

**Syntax vs semantic:** Roslyn syntax-only is not an upgrade over tree-sitter for StarGate (polyglot WASM already parses `.cs`). The only interesting layer is **bound symbols**. Bound symbols require compilation context.

**Without a full `.sln`/`.csproj`:** `ParseText` works; `SemanticModel` without references is a false friend (lots of missing symbols). Ranking on that would be worse than lexical.

**VB vs C#:** StarGate is polyglot. Roslyn C# does nothing for JS, SQL, Razor markup, JSON, comments. Alora is C# MVC5 **plus** JS/Razor/SQL/VB mounts. A C#-only plugin must not become a second retrieval stack.

### 3.3 Overlap estimate (objective)

Of the hypothesis’s proposed ranking/graph signals (declarations, heritage, calls, implementations, callers):

| Signal | Already in StarGate | Unique if Roslyn binds |
|--------|---------------------|------------------------|
| Type/method declarations as artifacts | Yes (tree-sitter defs) | Partial classes / overload identity |
| Heritage implements/extends | Yes (`base_list` + I-prefix) | Explicit interface impl, no I-prefix types, aliased names |
| Name-based calls | Yes (`calls`) | Overload / same-name method disambiguation |
| DI depends-on | Yes (ctor `I*`) | Non-`I` abstractions, generic `IOptions<T>`-style names |
| Interface → impl | Partial (Ninject Bind/To + name resolve) | All implementers, not just Ninject files |
| MVC endpoints / SQL / EF / JS actions | Yes (enrichers) | **None — do not replace** |
| Query-time ranking using graph | **No** (experiment B still later) | N/A — ranking join is **not** this neighbors fix |

**Plain statement:** tree-sitter + lexical + ADR-0026 already cover **on the order of 80% of the named relation types** the hypothesis wanted from Roslyn. The remaining ~20% is **identity quality** (fewer dangling `target_id`s, fewer false `calls` to `ToString`/`Save`/`Get`), not a new kind of retrieval.

If experiment B (use existing edges in ranking) moves Precision@K, Roslyn’s remaining job is graph **precision**, not ranking architecture.

---

## 4. Cherry-pick vs NuGet

**Recommendation: NuGet public APIs or nothing. Do not vendor `C:\Repo\roslyn`.**

- Cherry-pick: wrong default (monorepo size, MSBuild of the compiler, drift).
- NuGet: `Microsoft.CodeAnalysis.Workspaces.MSBuild` + `Microsoft.CodeAnalysis.CSharp.Workspaces` in a **throwaway sidecar** if experiment C is ever justified.
- Tiny MIT snippet uniquely necessary: **none identified**. `SymbolFinder` and `SemanticModel` are the public surface.

---

## 5. Risks and cost (scalability)

### 5.1 Alora / .NET Framework 4.8 (first-class)

Spot-check of **alora-plus** (not modified):

- `AloraWebApp.WebUI.csproj`: ToolsVersion 15, **non-SDK** csproj, `TargetFrameworkVersion` **v4.8**, MVC Web Application `ProjectTypeGuids`, thousands of explicit `<Compile>` / HintPath lines, **`packages.config`**, `packages\*.dll`, **`External Libraries\AloraBP.dll` / `AloraDL.dll`**.
- `AloraWebApp.Services.csproj`: ToolsVersion 12, v4.8, `packages.config`, LangVersion 7.3 on some configs.
- 28 `packages.config` files. Multiple `.sln` files (`AloraWebApp.sln`, WebUI, PhysicianPortal, Franchise).

`MSBuildWorkspace` needs a working MSBuild + restored packages + HintPaths. Failure modes: missing `packages/`, missing External Libraries, web-application project types, multi-sln, x64 vs AnyCPU. **Semantic quality on Alora is not guaranteed.** A PoC that only works on SDK-style net8 fixtures is not evidence for the product corpus.

`AdhocWorkspace` / `CSharpCompilation.Create` without those refs will not bind Alora types. Do not fake a compilation and call it compiler-semantic.

### 5.2 Index-time vs query-time

| Approach | Latency | Invalidation | Blast radius |
|----------|---------|--------------|--------------|
| Current tree-sitter per dirty file | Search: FTS only (fast). Index: per file | File hash | That file’s artifacts/edges + name backfill |
| Query-time Roslyn | **Breaks search SLO** | N/A | N/A |
| Offline Roslyn into existing `edges` / optional columns | Search stays FTS+weights | Solution or project compile | **Dependents of a changed public API**, not one file |

**If anything Roslyn is done later: offline index into existing SQLite only.** Join to current artifacts by `(path, name)` or a new optional `symbol_id` column on artifacts/edges — **same tables**, not a parallel graph. Query-time Roslyn is **REJECT**.

Invalidation: a one-line change in a widely used interface can require re-binding many files. That is a different cost model than ADR-0030 cheap change detection. Scalability objection is not theoretical: Alora WebUI csproj is already huge.

### 5.3 Ranking regression

“Smart” weights can bury the BM25 hit the operator wanted. Lexical must remain **dominant**. Any structural/Roslyn term is a **bounded multiplier on an existing candidate**, not a second list. Kill if MRR on identifier goldens falls or prose queries get worse.

### 5.4 Polyglot / plugin vs second stack

Roslyn is C#-only. JS, SQL, Razor markup, JSON, comments: **do not call Roslyn**. Ranking plugin, not a second engine. VB stays on the custom parser unless a later study says otherwise (out of scope here).

---

## 6. Product-cut compliance

| Allowed if ever built | Violates product cut |
|-----------------------|----------------------|
| Extra weights in `applyCodeLexicalRanking` / `lexicalSearch` | Embeddings / vector hybrid polish |
| Optional C# signals written into existing `edges` | New MCP tools |
| Adapter behind ranking/graph contract | `stargate_answer` / messIA |
| Measure with existing `tools/search-quality` goldens + telemetry tags | QueryNormalizer translation / search expansion as a substitute for ranking |
| | Codegraph aliases / renaming StarGate APIs |
| | Parallel retrieval engine |
| | explore-lite / unbounded impact (already a follow-on; do not hitch Roslyn to it) |

`Architect` line for a future ADR (only if B fails and C is approved):  
`Architect: DEFER — …` unless the user explicitly reprioritizes a C# compiler-identity spike.

---

## 7. Proposed smallest path (layered; do not skip)

### Experiment A — current (baseline)

Existing MCP lexical search + existing goldens (`docs/guides/search-quality-manual-tests.md`, `tools/search-quality/`). No code change.

**Measure:** Precision@5 / Precision@10, MRR, NDCG@10 on a **fixed** alora-plus identifier set (e.g. `IOasisEService`-style type names) **and** a prose set. Also p50/p95 search latency, index size, index warm time.

### Experiment B — structural weighting on **existing** data (no Roslyn)

**Separate from the neighbors class-seed fix.** Ranking still does not join the graph. B is the only experiment cheap enough to be NOW-shaped **if** the user later asks to implement ranking — it is still **not** an ADR in this note.

Idea: after FTS candidate fetch, join `artifacts.type` and hop-1 `edges` (implements / depends-on / interface-binding / exact-name neighbors). Bounded multipliers. Identifier-shaped queries only. Lexical score remains the base.

**Success (all required):**

- Identifier queries: MRR **+0.05** or Precision@5 **+10% relative** vs A, **and**
- Prose queries: Precision@10 **does not drop** more than 2 points, **and**
- Search p95 **< +10 ms** vs A, **and**
- No new tables, no new MCP tools, no .NET process.

**Kill B (stop; do not proceed to C):**

- Identifier MRR does not move ≥ 0.05, **or**
- Prose Precision@10 drops > 2 points, **or**
- p95 search latency +10 ms or more.

If B succeeds, **stop**. Ship the ranking tweak. Roslyn is then optional graph-precision work, still DEFER.

If B fails because inspection shows **name-ambiguous `calls` / dangling `target_id`** as the cause (many same-name methods), that is the **only** evidence that experiment C is worth a throwaway.

### Experiment C — Roslyn symbol weighting on the **same candidate set** (not default)

Throwaway .NET sidecar, NuGet only, **offline**. For C# files that bind, write identity keys / higher-confidence `target_id` into **existing** `edges` (or a nullable `compiler_symbol_key` on artifacts). Ranking still experiment B’s join.

**Gate before writing product code:** `MSBuildWorkspace.OpenSolutionAsync` on `C:\Repo\alora-plus\AloraWebApp.sln` (or the project that actually builds) reports load + `SemanticModel.GetDeclaredSymbol` hit-rate on a sample of public types. **Kill C if** workspace diagnostics dominate, packages/External Libraries fail, or bind rate on sample types is poor (treat “poor” as majority of sampled public types unresolved — do not tune a number in lieu of looking at the log).

**Success vs B:** further MRR/Precision@5 gain on the **name-collision** subset only; index time and size reported; warm incremental cost vs current per-file parse.

**Kill C:** no extra gain on that subset, Alora load failure, or index time becomes solution-wide with no operator-acceptable bound.

C must be an **adapter** (narrow signal provider). Not scattered `if (roslyn)` in `lexicalSearch`.

### Experiment D — candidate expansion depth=1

**Do not run until C succeeds.** Risk: graph explosion (`calls` on `Save`/`Get`). If ever: expand at most N extra artifacts from hop-1 **resolved** edges of exact-name hits; cap N (e.g. 5); identifier queries only.

**Kill D:** result list dilutes Precision@5 vs C, or latency bound missed.

---

## 8. What not to do (anti-spaghetti)

1. **Do not** add a parallel retrieval engine beside lexical FTS.
2. **Do not** cherry-pick Roslyn compiler internals into StarGate. NuGet public APIs or nothing.
3. **Do not** duplicate ADR-0026 neighbor edges under a new “Roslyn graph” schema.
4. **If** Roslyn is used later: **narrow signal provider** behind the existing ranking/graph contract (adapter). No scattered ifs in the search path.
5. **No** new MCP tools. **No** answer/embeddings. **No** QueryNormalizer expansion as ranking.
6. **Do not** skip A→B→C→D into a knowledge graph or explore-lite rewrite.
7. **Do not** run Roslyn on JS, SQL, Razor markup, JSON, or comments.
8. **Do not** call query-time `FindReferences` from `stargate_search`.
9. **Do not** replace tree-sitter. Incomplete files and non-C# languages stay on the current parsers.
10. **Do not** reopen operator `hybrid`/`semantic` modes; that word in MCP means embeddings.

---

## 9. Cost vs opportunity vs product cut

| Option | Architect | Why |
|--------|-----------|-----|
| Hop-1 inbound implements expansion + lean empty neighbors | **NOW** (this branch; extends `stargate_neighbors`, no new ADR) | Live class-seed inbound was empty by DI graph shape; uses existing edges |
| Ranking join on existing edges (B) | **DEFER as ADR**; **smallest measurement** if quality work is scheduled | Extends current search; no subsystem; separate from the neighbors fix |
| Roslyn NuGet sidecar into existing SQLite (C) | **DEFER** | Unique ~20% identity; new .NET host; Alora MSBuild unknown; class-seed inbound no longer needs FindImplementations |
| Cherry-pick roslyn source | **REJECT** | Size/build/update; NuGet already exposes the APIs |
| Query-time Roslyn / new MCP / vector hybrid | **REJECT** | Product cut + latency + spaghetti |
| Replace tree-sitter with Roslyn parser | **REJECT** | Polyglot + incomplete code + cost |

**Opportunity:** moderate for C# neighbor **precision** after B is known; low for ranking architecture (ranking is under-using data we already have). **Cost of C:** high (dotnet runtime, MSBuild, solution invalidation, adapter, tests on net48). **Cost of B:** small TypeScript change in `lexicalSearch` / ranking module.

Pending product NOW work (e.g. ADR-0048 in live docs) should not be blocked by this study.

---

## 10. Open questions

1. On a current alora-plus index: what fraction of `calls` / `implements` edges have `target_id` NULL vs resolved? (SQL one-liner; answers how much identity pain exists.)
2. Does `MSBuildWorkspace` actually open `AloraWebApp.sln` with restored `packages/` and External Libraries on the operator machine? **Unknown — must be measured before any C.**
3. Which golden queries fail today because of **ranking** vs **missing/wrong edges**? B vs C depend on that split.
4. Partial classes and overloaded methods: how often do they appear in operator identifier queries vs goldens?
5. Should VB ever get `Microsoft.CodeAnalysis.VisualBasic`? Out of scope until C# B/C are decided.

---

## 11. Suggested next step (no Roslyn ADR)

1. Keep this note as the decision record.
2. **Done (NOW, this branch):** hop-1 inbound implements expansion + lean empty `neighbors`. Motivating case: `ReportRepository` class seed. Roslyn still DEFER.
3. If the user wants a ranking experiment: implement **only B** behind existing `applyCodeLexicalRanking` / `lexicalSearch`, measure A vs B on alora-plus goldens, apply kill-criteria.
4. Do **not** scaffold a .NET sidecar, do **not** add NuGet to StarGate, do **not** open an ADR for Roslyn unless B is killed for name-collision reasons **and** Alora workspace load is shown to work.
