# Continuity — StarGate-SDD session handoff



Use this doc as the first read when starting a new agent/human session on this package.



## Project



| Item | Value |

|------|-------|

| Path | `C:\Repo\StarGate-SDD` |

| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |

| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |

| Operator client priority | **VS Code host + Claude Code extension first** — project `.mcp.json` (`mcpServers`); Cursor and Copilot secondary ([ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); distribution [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md)). |

| **Beta scope (NOW)** | **Next cut:** database specialist ([ADR-0035](./adr/0035-database-specialist-ssdt-lexical-graph.md)) + EF entity graph ([ADR-0036](./adr/0036-ef6-entity-graph-enricher.md)). Prior cut lexical+graph **ADR-0025–0034 Implemented**. messIA / answer / embeddings **DEFER**. |





## Forbidden



- Do **not** read, cite, or depend on **skills-graph** docs (including `docs/Achived` / archive trees there).

- Do **not** introduce a **skills-graph runtime dependency**. StarGate-SDD is standalone.

- Do **not** read, list, or search `docs/Archive/` by default (exclude `docs/Archive/**` on repo-wide search). Exception: user explicitly asks to review historical / archived ideas.

- Do not treat `docs/Archive/` as live architecture truth.



## Closed ADRs (0001–0023)



Implemented decisions live in [`Archive/adr/`](./Archive/adr/). Summary:



| ADR | Decision |

|-----|----------|

| [0001](./Archive/adr/0001-one-db-per-repo.md) | One SQLite index per repo: `<repo>/.StarGate-SDD/index.sqlite` |

| [0002](./Archive/adr/0002-vertical-search.md) | Vertical search via `specialist.searchRankedResult`; no silent cross-repo |

| [0003](./Archive/adr/0003-grep-no-translate.md) | `stargate_grep` separate; no QueryNormalizer on grep |

| [0004](./Archive/adr/0004-query-normalizer-translategemma.md) | QueryNormalizer / TranslateGemma at **search** query time only |

| [0005](./Archive/adr/0005-provider-ports.md) | Ports: Embed (Ollama), Generate (messIA), Retrieve (StarGate) |

| [0006](./Archive/adr/0006-telemetry-sqlite-sink.md) | Local SQLite telemetry + injectable sink |

| [0007](./Archive/adr/0007-answer-vertical-search.md) | `stargate_answer` same vertical `specialist`/`repo` contract as search |

| [0008](./Archive/adr/0008-deleted-file-cleanup.md) | Incremental index removes deleted-file artifacts |

| [0009](./Archive/adr/0009-persistent-translation-cache.md) | Persistent translate cache at workspace `.StarGate-SDD/` |

| [0010](./Archive/adr/0010-tree-sitter-code-parsers.md) | Tree-sitter tags parsers for `code` specialist (JS/TS/TSX; pinned WASM) |

| [0011](./Archive/adr/0011-languages-enrichers-profiles.md) | Languages + enrichers + profiles (`STARGATE_CODE_PROFILE=alora`) |

| [0012](./Archive/adr/0012-alora-db-grill-doc-split.md) | Split Alora DB grill into live DB + other pendings; archive monolith |

| [0013](./Archive/adr/0013-incremental-edges-alora-sql-search.md) | Dirty-path edge replace + artifact reconcile; Alora SQL call-sites; hybrid `semanticSkipped` / `embeddingsCoverage` + lean `rankChannel` |

| [0014](./Archive/adr/0014-enricher-passes-and-inrepo-registry.md) | Pass-oriented Alora enrichment, typed relations, and in-repository enricher registry |

| [0015](./Archive/adr/0015-alora-plus-code-manual-validation.md) | Alora-plus code index manual validation; lexical goldens 18/18; code lexical re-ranking |

| [0016](./Archive/adr/0016-mcp-roots-multi-folder-index-units.md) | MCP roots + multi-folder index units; default text index; Phase 6 manual smoke deferred/cancelled |

| [0017](./Archive/adr/0017-operator-distribution-npx-init.md) | npm/`npx`/`init` distribution; pack/source Beta path; VS Code-first docs; npm publish Phase 2 DEFER until auth |

| [0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md) | VS Code-first `stargate-sdd setup` wizard; multi-client MCP registration; global env omits `STARGATE_WORKSPACE_ROOT` |

| [0019](./Archive/adr/0019-workspace-sync-auto-index-policy.md) | Workspace `plan`/`sync`/`enable` + auto-index policy (`off`/`ask`/`missing-text`); CLI fallback vs MCP roots |

| [0020](./Archive/adr/0020-durable-index-jobs-resume-on-boot.md) | Durable index job + lexical resume-on-boot; Phase 4–5 (watcher / detach) deferred |

| [0021](./Archive/adr/0021-search-telemetry-reports.md) | Search telemetry enrich + CLI `report search` / `report compare`; disposable goldens kit; Phase 3 LLM eval deferred |

| [0022](./Archive/adr/0022-per-repo-text-exclude-paths.md) | Per-repo `text-exclude.json` under `.StarGate-SDD/` — text collect skip, re-index purge, ranking penalty via `isTextExcludedPath()` |

| [0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) | VS Code host + Claude Code extension primary operator path; live docs hygiene / skills-graph bleed scrub |



Closed through [0034](./Archive/adr/0034-lexical-ranking-refine-and-regression-goldens.md) (mounts + cross-mount graph + ranking/goldens). [0033](./Archive/adr/0033-cross-mount-graph-resolution.md), [0032](./Archive/adr/0032-satellite-mount-extra-walk-roots.md), [0031](./Archive/adr/0031-indexer-latency-follow-ons.md) (follow-ons skipped — 0030 sufficient). Indexer latency **[0030](./Archive/adr/0030-indexer-latency-cheap-change-detection.md)** Implemented. Product-cut **0025–0026**; graph **0027–0028**; exclude **0029**. Do **not** reopen 0025–0026.



## Live docs index



- [`README.md`](./README.md) — docs layout and archive policy

- [`guides/`](./guides/) — operator / config guides (incl. [`smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md), [`satellite-mounts.md`](./guides/satellite-mounts.md), [`publish-npm.md`](./guides/publish-npm.md), [`search-quality-manual-tests.md`](./guides/search-quality-manual-tests.md), [`alora-plus-lexical-query-reference.md`](./guides/alora-plus-lexical-query-reference.md) — supplementary, not SoT)

- [`design/`](./design/) — living design notes

- [`messia-api-contract.md`](./messia-api-contract.md) — messIA HTTP contract

- Package overview: [`../README.md`](../README.md)

- Pending ADRs: [`adr/README.md`](./adr/README.md)



## How to run



```bash

# Tool checkout (keep separate from the MCP client workspace under test)

cd C:\Tools\StarGate-SDD

npm ci

npm run build

npm test

npm start                    # MCP stdio (same as bare stargate-sdd / stargate-sdd-mcp)

npm run cli -- discover      # ops CLI: discover | index | status | init | setup | doctor

npm run pack:smoke           # ADR-0017: npm pack + tools/list from tarball

```



Operator walkthrough: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md) (VS Code + Claude Code: `setup --clients claude-code` / project `.mcp.json`; Cursor / Copilot secondary). Publish: [`guides/publish-npm.md`](./guides/publish-npm.md). Distribution: [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md). Setup wizard: [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md). Client priority: [ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md).



**Beta:** lexical search validation needs neither Ollama nor messIA. Optional later (DEFER): Ollama for embeddings / query translate; `MESSIA_BASE_URL` for unlisted `stargate_answer`.



## Beta exit checklist (NOW — search without LLM)



1. MCP install / config (**VS Code + Claude Code extension first**; Claude Code §4.0b human sign-off **PASS** 2026-07-28; Copilot §4.0 alternate)

2. Multi-repo workspace setup (explicit `repo`; no silent cross-repo)

3. Validate **text** specialist search — lexical / ranked hits; no LLM

4. Validate **code** specialist search — lexical / ranked hits; no LLM

5. CLI / MCP ops green (`init`, `doctor`, `index`, `discover`, `status`)



**DEFER (not beta exit):** local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma); `stargate_answer` / messIA generation; embeddings hybrid / semantic polish; npm publish. Pending ADR LLM notes: [`adr/README.md`](./adr/README.md). See [`.agents/skills/north-star/SKILL.md`](../.agents/skills/north-star/SKILL.md).



## MCP tools + search contract (product cut)



| Tool | Role |

|------|------|

| `stargate_discover` | Repos, indexes, inferred specialists |

| `stargate_index` | Incremental/full **lexical** index (embeddings queue may exist — **DEFER** investment; default `embeddings.enabled=false`) |

| `stargate_search` | Vertical specialist search; **lexical only** after ADR-0025; optional `detail: "lean"\|"full"` |

| `stargate_grep` | Raw FTS (no translation); same `detail` flag |

| `stargate_neighbors` | Code symbol graph neighbors (`direction: out\|in\|both`; `hops` 1–3 ADR-0028); same `detail` flag |

| `stargate_status` | Lexical readiness, durable index job (no provider health / embedding queue) |

| `stargate_answer` | **Unlisted** after ADR-0025 — messIA synthesis **DEFER** |



**Search contract:** require `query` + `specialist` (`code` \| `text`); MCP mode = **lexical only** (ADR-0025). Pass `repo` when multiple units present. ADR-0024: minified `content[].text`; default `detail: lean`. Six listed tools; `stargate_answer` unlisted.



## Backlog (next)



**Product cut 0025–0034 Implemented (Archived).** Satellite mounts (`mounts.json` / `extraWalkRoots`) fold example trees into the parent sqlite; cross-mount neighbors demo GenerateClaimForDS ↔ VB `GenerateClaim_AloraPlus`; goldens 18/18 + mount probes. Schema: [`guides/satellite-mounts.md`](./guides/satellite-mounts.md). **Manual smoke (VS Code + Claude Code):** [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md). Local evidence dumps: `tools/search-quality/runs/adr-0034-*` (gitignored).

**Pending ADRs:** [0035](./adr/0035-database-specialist-ssdt-lexical-graph.md) (`db` specialist — **next cut**), [0036](./adr/0036-ef6-entity-graph-enricher.md) (EF entity graph). Queue: [`adr/README.md`](./adr/README.md).

**Closed recently:** 0034, 0033, 0032, 0031, 0030, 0029, 0028, 0027, 0026, 0025, 0024, 0023, 0021, 0022, 0019, 0020.

### NOW — next session / operator

- **Next product cut — ADR-0035** — Phases **1–2 done** (`SpecialistId` + `db` collect + FK `references-table`). Next: **Phase 3** (join `calls-sql*` targets). Opt-in index: `npm run cli -- index <parent> --full --specialistIds db` (or `code,text,db`). MCP enum still deferred (Phase 5). Plan: [`adr/0035-…`](./adr/0035-database-specialist-ssdt-lexical-graph.md).
- **ADR-0036** — EF `[Table]`/`[ForeignKey]`/nav enricher; schedule after or overlapping 0035 Phase 2.
- **Ops / dogfood** — Classic mounts smoke still valid (AloraBP/AloraDL only on plus): [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md). **Do not** mount `aloradatabase` into alora-plus — index `C:\Repo\aloradatabase` as its own unit (workspace root or companion/`extraRoots`); SSDT lives under `Alora Databases/dbo`. Optional `text-exclude.json` there for `Scripts`/`Snapshots` when that repo is indexed.
- **Live SQL / PowerShell FK dump** — offline JSON ingest only (0035 Phase 6); **no** `Invoke-Sqlcmd` inside indexer.
- **G2** — residual `Html5TextBoxFor` only. No further G2 unless new ctor regressions.
- **G3** — exact-name + type boost + **token exact-name** (ADR-0034) for multi-word queries.

### Needs user OK

- MCP enum `specialist=db` (0035 Phase 5), catalog JSON ingest (Phase 6), G6 / LLM / template swap.


### Known gaps / DEFER (no ADR or not NOW)



- **Method overloads / signatures** — artifacts `UNIQUE(path, name, source)` collapses same-name overloads to one row. **Do not implement now.** First step later = conceptual proof / evaluate worth — not jump to ADR unless evidence justifies it. See dogfood gaps **G6**.

- **G4** — governance docs ≠ indexed symbols (stale vocabulary); not a core product bug.

- **G5** — Cursor without sticky `extraRoots` / env; secondary host friction, not core product.

- **Custom FTS tokenizer / camelCase split** — search-quality backlog only.

- **VACUUM / aggressive optimize** — low-priority ops note; not an ADR.

- **Indexer latency follow-ons** — single-read dirty, text_fts skip, job heartbeat, parse pool — **DEFER** unless 0030 metrics regress (ADR-0031 Phase 0 skipped all).

- **Same-mtime + same-size content replace** — rare missed dirty after 0030 cheap detection; accept for product cut.

- **LLM bucket:** messIA; Ollama / QueryNormalizer; answer re-enable; semantic/hybrid polish; embedding workers.

- **REJECT for product cut:** IndexCoordinator-style renames; SQL job-claim tables.

- Parking: UI / Docs specialists; html/css opt-in; ADR-0013 leftovers; enricher plugin loader; ADR-0016 Phase 6 / ADR-0020 Phase 4–5 / ADR-0019 watch — unless product asks. **DB specialist** moved to pending ADRs **0035/0036** (no longer parked DEFER).



### Backlog (later)



- `search_global` (explicit multi-repo only)

- ALORA template Codegraph → StarGate swap (agent/template refactor)

- Extra dogfood probes (Ninject bindings, SP `calls-sql-strong`, ViewModelsHelpers)



### Done (recent product / dogfood)

- ADR-0032–0034 Implemented and Archived — mounts + cross-mount neighbors + goldens/regression
- Operator smoke guide — [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md) (VS Code + Claude Code)
- GenerateClaimForDS neighbors demo — plus #50703 → VB `GenerateClaim_AloraPlus` #151151 (`mount/AloraBP/…`); reverse in OK
- ADR-0034 ranking — exact-name injection for long query tokens; plus goldens **18/18**; mount goldens **3/3**
- Mounts — generic `mounts.json`; path identity `mount/<id>/…`; text specialist shares parent DB; discover shows mounts on parent
- DB specialist research scaffold — [`design/database-specialist-research.md`](./design/database-specialist-research.md) (DEFER product; not implemented)

- G3 ranking — exact-name base (24) + type boost (1.75×) for interface/class/… when name equals query; `IOasisEService` **#1** (id 49274); `npm test` **291**

- Ops dogfood (2026-07-30) — warm after exclude walk-skip: wallMs ~1.2–1.8s, `dirtyFiles: 0` (was ~85), `templatesFs: 0`, `filesTotal` 15525 (excludes omitted from walk)

- Exclude dirty-loop fix — walk/hash/stamp skip `text-exclude` paths; alora-plus seed + `.min` variants; test `does not restamp excluded paths`

- G2 live repair — 2049 ctor-overwrite residuals reparsed to `class` (`TimePeriod`, Franchise `AccountController`, …); script `g2-repair-ctor-residuals.cjs`

- ADR-0030 — indexer latency pack (mtime/size short-circuit, conditional backfill, batch file_state, walk caps, PRAGMAs, phase telemetry)

- ADR-0031 — follow-ons skipped (0030 metrics sufficient for product cut)

- G2 — skip C# constructors as symbols so class rows are not overwritten

- ADR-0029 — code hard-skip for `text-exclude.json`; alora-plus Grunt seed local

- ADR-0028 neighbors `hops`; `stargate_status` lexical-only + lock hint; `repo_unknown`; ADR-0027 target backfill

- Product-cut ADR-0025–0026 closed (do not reopen)



## Constraints



- **KISS** — minimum code that solves the problem

- **Token-first** — lean retrieval payloads; prefer ranked hits over dumps

- **English-only** repo artifacts (code, docs, commits, messages)

- **No MCP tool proliferation** — no Codegraph aliases; unlist answer (0025) rather than add tools

- **VS Code host + Claude Code extension first** — primary operator path (`.mcp.json`); Cursor / Copilot secondary



## Session transition (after a milestone / ADR)



Before commit or handoff: use **doc-keeper** (`.cursor/skills/doc-keeper`) and the phase-closure rule. Refresh this file with a four-part next-session block:



1. **Starting state** — tests (`npm test`); ADRs just closed

2. **Session objective** — next pending ADR under `docs/adr/`

3. **Core pending** / **Open questions** / **Nice-to-have**

4. **Exit criteria** — measurable close conditions



## Next-session prompt

1. **Starting state** — ADR-0025–0034 Implemented and Archived (0032–0034 closed this session). Smoke guide: [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md). `npm test` green (**291**). alora-plus goldens **18/18**; mount goldens **3/3**; neighbors GenerateClaimForDS demo PASS. Primary host: VS Code + Claude Code + `.mcp.json`. Pending ADR queue empty. DB research parked (not implemented).

2. **Session objective** — Ops/dogfood on mounts smoke, or next backlog item only with explicit user ask (G6 conceptual proof, template swap DEFER, ops polish). Do not reopen 0025–0026; no DLL; no embeddings/answer/messIA; do not start DB specialist implementation without explicit ask.

3. **Core pending** / **Open questions** / **Nice-to-have** — Residual risks: two parents claiming same mount unsupported (document only); `calls → GenerateClaimForDS` stays dangling (ambiguous names, ADR-0027); artifact ids drift after reindex (match path/name). DEFER: G6, FTS tokenizer, LLM, 0031 follow-ons, DLL, DB specialist product.

4. **Exit criteria** — Product-cut queue empty; keep `npm test` green; any new work needs explicit ask + (if structural) new ADR under `docs/adr/`.

### Regression recipe (mounts + plus)

```powershell
cd C:\Repo\StarGate-SDD
npm test
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora.json --repo C:/Repo/alora-plus
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora-mounts.json --repo C:/Repo/alora-plus
node tools/search-quality/runs/adr-0034-neighbors-regression.mjs
```

Mounts config (example only): [`guides/satellite-mounts.md`](./guides/satellite-mounts.md). Operator smoke: [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md). Distinct from `STARGATE_EXTRA_ROOTS` companion units.



### Beta checklist status (items 1–5)



| # | Item | Status |

|---|------|--------|

| 1 | MCP install / config (VS Code + Claude Code extension first) | **Pass** — programmatic smoke + **Claude Code human sign-off PASS** (Phases 1–6, 2026-07-28; [§4.0b](./guides/zero-to-operator-test.md)) + **VS Code `setup` smoke PASS** (2026-07-28). Primary path: Claude Code extension + project `.mcp.json` (not Copilot). Evidence: repo-a single-repo (`discover`, `index`, text+code search); parent multi-repo (`repo_required`, isolated repo-a/b); `grep` + `status`. Copilot §4.0 / Cursor remain secondary. |

| 2 | Multi-repo workspace (`repo` explicit) | **Pass (MCP smoke)** — 3 repos; `repo_required` without explicit `repo`. |

| 3 | Text specialist lexical | **Pass (self-dogfood)** — 5/5 text goldens (T5 → `docs/adr/`). alora-plus has no text goldens (code-only profile). |

| 4 | Code specialist lexical | **Pass** — 5/5 self-dogfood C1–C5; alora-plus **18/18** (`goldens-alora.json`; triage [`alora-triage-after.md`](../tools/search-quality/runs/alora-triage-after.md)). |

| 5 | CLI / MCP ops green | **Pass** — `npm test` green; CLI ops; MCP six-tool smoke (ADR-0025); **`npm run pack:smoke`** expects six tools after 0025. |



**ADR-0025 smoke (2026-07-29):** agent `tools/list` against built `dist` — 6 tools; answer absent; search mode `["lexical"]`; lexical search PASS; answer call → product-cut error. No Ollama.



**ADR-0024 smoke (2026-07-29; recheck 2026-07-30):** lean vs full PASS on VS Code + Claude Code (StarGate-SDD only) — `originalQuery` absent in lean when equal to `query`; snippets capped ~240; code lean hits without snippets; `repo` isolation.



**ADR-0026 operator smoke (2026-07-29):** VS Code + Claude Code — discover 2 units (`mcp_roots`); search `IDocumentTypeService` → id **48159**; neighbors `in` → 5 (DocumentTypeService implements; four controllers depends-on). Sticky companion via `.mcp.json` `STARGATE_EXTRA_ROOTS`.



**`repo_unknown` smoke (2026-07-30):** VS Code + Claude Code — invented nested path → `error: repo_unknown` + unit list; `OasisExportResult` → **67397**; neighbors `in` → 3 callers.



**ADR-0027 smoke (2026-07-30):** live alora-plus backfill → **26920** `target_id`; `neighbors(OAExportE#67344, out)` → `IOasisExporter` **67246** with path. After ADR-0030, backfill runs only on code writes / `--full` / `--repair-targets`.



**ADR-0028 smoke (2026-07-30):** `neighbors(OAExportE#67344, out, hops=2)` → hop2≥1 with resolved ids; `neighbors(IOasisExporter#67246, in, hops=2)` → hop1=3 / hop2=15 with ids. Reload MCP after build for VS Code.



**ADR-0017 closed (2026-07-28):** pack/source distribution sufficient for Beta exit item 1; `npm run pack:smoke` pass. npm publish Phase 2 **DEFER** until registry auth. **`setup`/`init` auto-local:** when run from a built checkout, MCP config uses `node …/dist/adapters/mcp/server.js` (no npm 404); `--npx` forces published entry post-publish.



## First action for a new session



1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).

2. Skim this file + [`README.md`](../README.md) + north-star (**product cut** = lexical + graph; 0025–0034 Implemented/Archived).

3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.

4. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive. Operator path: VS Code + Claude Code + project `.mcp.json` (with sticky `STARGATE_EXTRA_ROOTS` when companions are needed). Cursor secondary. Note: mounts (`extraWalkRoots` / `mounts.json`, ADR-0032) are distinct from companion `extraRoots`. Mounts smoke: [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md).

5. Pending ADRs: check [`adr/README.md`](./adr/README.md) — product-cut queue empty.



### Index alora-plus (graph / ADR-0026)



```powershell

cd C:\Repo\StarGate-SDD

$env:STARGATE_CODE_PROFILE = "alora"

$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"

npm run cli -- index C:\Repo\alora-plus --full

# Or repair dangling targets without full reparse:

# node tools/search-quality/runs/adr-0026-backfill-targets.cjs C:\Repo\alora-plus\.StarGate-SDD\index.sqlite

```



Incremental index is cheap after ADR-0030 (warm ~seconds). Edge repair without dirty code: `npm run cli -- index C:\Repo\alora-plus --repair-targets`. Job map: [`design/codegraph-jobs-to-stargate.md`](./design/codegraph-jobs-to-stargate.md).

