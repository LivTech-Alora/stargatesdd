# Continuity — StarGate-SDD session handoff

Use this doc as the first read when starting a new agent/human session on this package.

## Project

| Item | Value |
|------|-------|
| Path | `C:\Repo\StarGate-SDD` |
| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |
| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |
| Operator client priority | **VS Code host + Claude Code extension first** — project `.mcp.json` (`mcpServers`); Cursor and Copilot secondary ([ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); distribution [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md)). |
| **Beta scope (NOW)** | **Product cut:** lexical search/grep + graph neighbors — no LLM. **ADR-0025–0029 Implemented.** messIA / answer / embeddings **DEFER**. |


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

Closed through [0029](./Archive/adr/0029-code-path-exclude-hard-skip.md) (`text-exclude.json` hard-skips **code** collect too). Product-cut **0025–0026**; graph **0027–0028**; exclude **0029** Implemented.

## Live docs index

- [`README.md`](./README.md) — docs layout and archive policy
- [`guides/`](./guides/) — operator / config guides (incl. [`publish-npm.md`](./guides/publish-npm.md), [`search-quality-manual-tests.md`](./guides/search-quality-manual-tests.md), [`alora-plus-lexical-query-reference.md`](./guides/alora-plus-lexical-query-reference.md) — supplementary, not SoT)
- [`design/`](./design/) — living design notes
- [`messia-api-contract.md`](./messia-api-contract.md) — messIA HTTP contract
- Package overview: [`../README.md`](../README.md)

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

**Product cut 0025–0029 Implemented.** Live alora-plus **26920** `target_id` resolved; multi-hop neighbors via `hops`. Graph notes: [`tools/search-quality/runs/dogfood-2026-07-30-gaps.md`](../tools/search-quality/runs/dogfood-2026-07-30-gaps.md). Job map: [`design/codegraph-jobs-to-stargate.md`](./design/codegraph-jobs-to-stargate.md).

**Pending ADR:** none.

**Closed recently:** 0029, 0028, 0027, 0026, 0025, 0024, 0023, 0021, 0022, 0019, 0020.

- Dogfood open (log only): `IOasisEService` interface ranking bury (G3) — see dogfood log; no fix without approval
- Done: dogfood G2 — skip C# constructors as symbols so class rows are not overwritten (`UNIQUE(path,name,source)`); re-index alora-plus to refresh live tags
- Done: ADR-0029 — `text-exclude.json` hard-skips code collect; alora-plus Grunt seed local; **re-index alora-plus** to purge `site.js` / templates from index
- `search_global` (explicit multi-repo only) — backlog
- ALORA template Codegraph → StarGate swap — later agent refactor
- **DEFER LLM bucket:** messIA; Ollama / QueryNormalizer; answer re-enable; semantic/hybrid
- Done: ADR-0028 `stargate_neighbors` `hops` (1–3) multi-hop BFS
- Done: `stargate_status` lexical-only payload + SQLite-lock `indexJob.hint`
- Done: `repo_unknown`; ADR-0027 live repair (`OAExportE`→`IOasisExporter` outbound id)
- DB / UI / Docs specialists; html/css opt-in; ADR-0013 parking items; enricher plugin loader
- ADR-0016 Phase 6 / ADR-0020 Phase 4–5 / ADR-0019 watch — deferred unless product asks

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

1. **Starting state** — ADR-0025–0029 Implemented. `text-exclude.json` hard-skips text + code. alora-plus Grunt prefixes seeded locally. `npm test` 268/268 green. Primary host: VS Code + Claude Code + `.mcp.json`.
2. **Session objective** — Re-index alora-plus (apply 0029 + G2); or user pick G3 ranking ADR/fix / other backlog.
3. **Core pending** / **Open questions** / **Nice-to-have** — G3; `search_global`; ALORA template swap; LLM DEFER; `doctor` pathPrefixes report.
4. **Exit criteria** — Chosen item closed; or explicit defer; no answer/embeddings creep.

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

**ADR-0027 smoke (2026-07-30):** live alora-plus backfill → **26920** `target_id`; `neighbors(OAExportE#67344, out)` → `IOasisExporter` **67246** with path. Index path calls `backfillUnambiguousTargets` every run.

**ADR-0028 smoke (2026-07-30):** `neighbors(OAExportE#67344, out, hops=2)` → hop2≥1 with resolved ids; `neighbors(IOasisExporter#67246, in, hops=2)` → hop1=3 / hop2=15 with ids. Reload MCP after build for VS Code.

**ADR-0017 closed (2026-07-28):** pack/source distribution sufficient for Beta exit item 1; `npm run pack:smoke` pass. npm publish Phase 2 **DEFER** until registry auth. **`setup`/`init` auto-local:** when run from a built checkout, MCP config uses `node …/dist/adapters/mcp/server.js` (no npm 404); `--npx` forces published entry post-publish.

## First action for a new session

1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).
2. Skim this file + [`README.md`](../README.md) + north-star (**product cut** = lexical + graph; 0025–0028 closed — next is dogfood G2/G3 or user-prioritized follow-on).
3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.
4. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive. Operator path: VS Code + Claude Code + project `.mcp.json` (with sticky `STARGATE_EXTRA_ROOTS` when companions are needed).
5. Run adr-orchestrator only when a pending ADR exists under `docs/adr/` (none required for product cut).

### Index alora-plus (graph / ADR-0026)

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus --full
# Or repair dangling targets without full reparse:
# node tools/search-quality/runs/adr-0026-backfill-targets.cjs C:\Repo\alora-plus\.StarGate-SDD\index.sqlite
```

Job map: [`design/codegraph-jobs-to-stargate.md`](./design/codegraph-jobs-to-stargate.md).
