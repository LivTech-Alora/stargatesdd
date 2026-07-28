# Continuity — StarGate-SDD session handoff

Use this doc as the first read when starting a new agent/human session on this package.

## Project

| Item | Value |
|------|-------|
| Path | `C:\Repo\StarGate-SDD` |
| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |
| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |
| Operator client priority | **VS Code first** — defaults, setup, docs, manual validation; Cursor and Claude Code secondary ([ADR-0017](./adr/0017-operator-distribution-npx-init.md), [ADR-0018](./adr/0018-interactive-setup-multi-client-mcp.md)). |
| **Beta scope (NOW)** | **Search without LLM** — MCP install, multi-repo, text + code **lexical** search, CLI/MCP ops. Lexicographic / lexical quality improvements are in scope. Local LLM, embeddings work, and `stargate_answer` / messIA generation are **DEFER** until post-beta eval. |

## Forbidden

- Do **not** read, cite, or depend on **skills-graph** docs (including `docs/Achived` / archive trees there).
- Do **not** introduce a **skills-graph runtime dependency**. StarGate-SDD is standalone.
- Do **not** read, list, or search `docs/Archive/` by default (exclude `docs/Archive/**` on repo-wide search). Exception: user explicitly asks to review historical / archived ideas.
- Do not treat `docs/Archive/` as live architecture truth.

## Closed ADRs (0001–0014, 0022)

Implemented decisions live in [`Archive/adr/`](./Archive/adr/). Summary:

| ADR | Decision |
|-----|----------|
| [0001](./Archive/adr/0001-one-db-per-repo.md) | One SQLite DB per repo: `<repo>/.StarGate-SDD/index.sqlite` |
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
| [0022](./Archive/adr/0022-per-repo-text-exclude-paths.md) | Per-repo `text-exclude.json` under `.StarGate-SDD/` — text collect skip, re-index purge, ranking penalty via `isTextExcludedPath()` |

Pending ADRs:

- [0015 — alora-plus code manual validation](./adr/0015-alora-plus-code-manual-validation.md) (closeout / review)
- [0016 — MCP roots and multi-folder index units](./adr/0016-mcp-roots-multi-folder-index-units.md) (**DEFER** vs Beta lexical exit unless blocks multi-repo; after 0017 + 0018; LLM/answer items DEFER further)
- [0017 — operator distribution: npm / npx / init](./adr/0017-operator-distribution-npx-init.md) (Phases 1/3/4/5 + **2b docs done**; **Phase 2 publish blocked**; CLOSEOUT may use pack/source for Beta; publish DEFER)
- [0018 — interactive setup & multi-client MCP](./adr/0018-interactive-setup-multi-client-mcp.md) (**DEFER** vs Beta lexical exit until after 0017 CLOSEOUT unless blocks MCP install)
- [0019 — workspace sync & auto-index policy](./adr/0019-workspace-sync-auto-index-policy.md) (**DEFER** vs Beta; post-install; embeddings/Ollama DEFER further)
- [0020 — durable index jobs / resume-on-boot](./adr/0020-durable-index-jobs-resume-on-boot.md) (**DEFER** vs Beta; lexical-first resume; embedding drain **DEFER** further)
- [0021 — search telemetry reports](./adr/0021-search-telemetry-reports.md) (**Phase 0–1 done** — enrich + `report search`; Phase 2+ / LLM eval DEFER)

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
npm run cli -- discover      # ops CLI: discover | index | status | init | doctor
npm run pack:smoke           # ADR-0017: npm pack + tools/list from tarball
```

Operator walkthrough: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md) (VS Code-first `init --client vscode` / `.vscode/mcp.json`; Cursor secondary; upcoming `setup` per ADR-0018). Publish: [`guides/publish-npm.md`](./guides/publish-npm.md). Distribution: [ADR-0017](./adr/0017-operator-distribution-npx-init.md).

**Beta:** lexical search validation needs neither Ollama nor messIA. Optional later (DEFER): Ollama for embeddings / query translate; `MESSIA_BASE_URL` for `stargate_answer`.

## Beta exit checklist (NOW — search without LLM)

1. MCP install / config (**VS Code first**; Claude Code §4.0b human sign-off **PASS** 2026-07-28; Copilot §4.0 alternate)
2. Multi-repo workspace setup (explicit `repo`; no silent cross-repo)
3. Validate **text** specialist search — lexical / ranked hits; no LLM
4. Validate **code** specialist search — lexical / ranked hits; no LLM
5. CLI / MCP ops green (`init`, `doctor`, `index`, `discover`, `status`)

**DEFER (not beta exit):** local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma); `stargate_answer` / messIA generation; embeddings hybrid / semantic polish; npm publish; ADR-0016/0018/0019/0020 unless they block items 1–5. Pending ADR LLM notes: [`adr/README.md`](./adr/README.md). See [`.agents/skills/north-star/SKILL.md`](../.agents/skills/north-star/SKILL.md).

## MCP tools + search/answer contract

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full **lexical** index (+ optional embeddings queue — **DEFER** investment); stale path cleanup |
| `stargate_search` | Vertical specialist search |
| `stargate_grep` | Raw FTS (no translation) |
| `stargate_neighbors` | Code symbol graph neighbors |
| `stargate_status` | Coverage, embedding queue, provider health |
| `stargate_answer` | Vertical retrieval + messIA synthesis (**DEFER** for Beta — not an exit item) |

**Search contract (Beta):** require `query` + `specialist` (`code` \| `text`); prefer `mode: lexical`. Pass `repo` when multiple repos are present; otherwise expect `repo_required`. Grep stays separate and does not normalize/translate. Semantic/hybrid / answer / QueryNormalizer paths may exist in code — **DEFER** investment until post-Beta LLM eval.

## Backlog (next)

**Beta NOW:** lexical search validation + MCP ops (see Beta exit checklist above). Lexicographic / lexical ranking/index improvements that harden exit items 3–4 are in scope. Manual A/B: [ADR-0021](./adr/0021-search-telemetry-reports.md) Phase 0–1 done; **self-dogfood A/B evidence** in [`tools/search-quality/runs/`](../tools/search-quality/runs/) (`before.json`, `after.json`, `ab-analysis.md`).

**Beta NOW ADR order:** **0021** Phase 0–1 done → use report export for A/B; **0017** CLOSEOUT on pack/source (publish DEFER). After Beta: **0018** → **0016** → **0020** → **0019**.

- [ADR-0021](./adr/0021-search-telemetry-reports.md) — **Phase 0–1 done** (telemetry enrich + `report search` + tags); Phase 2+ DEFER
- [ADR-0017](./adr/0017-operator-distribution-npx-init.md) — Phase 2b docs done; Phase 2 npm publish DEFER; CLOSEOUT pack/source OK for Beta
- [ADR-0018](./adr/0018-interactive-setup-multi-client-mcp.md) — `stargate-sdd setup` wizard + multi-client MCP (**DEFER** vs Beta lexical exit unless blocks install)
- [ADR-0016](./adr/0016-mcp-roots-multi-folder-index-units.md) — MCP roots / multi-folder index units (**DEFER** vs Beta unless blocks multi-repo)
- [ADR-0020](./adr/0020-durable-index-jobs-resume-on-boot.md) — durable index jobs + resume-on-boot (**DEFER** vs Beta; embedding drain DEFER further)
- [ADR-0019](./adr/0019-workspace-sync-auto-index-policy.md) — workspace plan/sync/enable + auto-index policy (**DEFER** vs Beta)
- ADR-0015 closeout (independent; lexical evidence already aligned)
- `search_global` (explicit multi-repo only; never silent fan-out) — separate from ADR-0016
- Response compact / token budgets
- MCP smoke tests
- **DEFER LLM bucket:** messIA embeddings provider; Ollama / QueryNormalizer / TranslateGemma investment; `stargate_answer` validation/expansion; embedding-queue suppress-when-disabled; semantic/hybrid polish dependent on embeddings — eval later only if worth it
- DB / UI / Docs specialists (beyond `code` + `text`)
- html/css opt-in (registry present; enable via `code.languages`)
- ADR-0013 parking: CLI `search`, alpha fusion, edge evidence JSON, known-callee expansion
- External enricher plugin loader — **deferred**; in-repo registry only until a second real product needs it (no pending ADR)
- Alora database-specialist research is paused and archived; resume only by explicit user request with a new pending ADR

## Constraints

- **KISS** — minimum code that solves the problem
- **Token-first** — lean retrieval payloads; prefer ranked hits over dumps
- **English-only** repo artifacts (code, docs, commits, messages)
- **No MCP tool proliferation** — keep the seven-tool surface unless an ADR says otherwise
- **VS Code first** — primary operator MCP client for defaults and validation

## Session transition (after a milestone / ADR)

Before commit or handoff: use **doc-keeper** (`.cursor/skills/doc-keeper`) and the phase-closure rule. Refresh this file with a four-part next-session block:

1. **Starting state** — tests (`npm test`); ADRs just closed
2. **Session objective** — next pending ADR under `docs/adr/`
3. **Core pending** / **Open questions** / **Nice-to-have**
4. **Exit criteria** — measurable close conditions

## Next-session prompt

1. **Starting state** — Beta lexical exit items **1–5 human-validated via Claude Code** (Phases 1–6, 2026-07-28; [`zero-to-operator-test.md` §4.0b](./guides/zero-to-operator-test.md)). Beta = **search without LLM**. Self-dogfood goldens **10/10**; alora-plus **13/18** (`goldens-alora.json`; triage in [`tools/search-quality/runs/alora-triage-before.md`](../tools/search-quality/runs/alora-triage-before.md)). `npm test` green; `npm run pack:smoke` pass (2026-07-28).
2. **Session objective** — alora-plus ranking polish (13→15+ goldens); ADR-0015 closeout; ADR-0017 CLOSEOUT on pack/source (npm publish **DEFER**); `init --client claude-code` automation **DEFER** to ADR-0018.
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** `packages/` ranking penalty; fix U1/A2/D3 golden expectedPaths; ADR-0015 lexical evidence review + closeout
   - **Resolved:** Claude Code operator sign-off (`.mcp.json` + trust + new session); programmatic + human MCP smoke; `--goldens`/`--repo` harness; pack:smoke consumer path
   - **Nice-to-have / DEFER:** npm publish; ADR-0018 (`setup` wizard, `init --client claude-code`); ADR-0016/0020/0019; LLM/embeddings/answer paths
4. **Exit criteria** — alora goldens ≥15/18 or accepted misses documented; ADR-0015 moved to Archive; ranking changes re-run goldens; npm publish remains DEFER

### Beta checklist status (items 1–5)

| # | Item | Status |
|---|------|--------|
| 1 | MCP install / config (VS Code first) | **Pass** — programmatic smoke + **Claude Code human sign-off PASS** (Phases 1–6, 2026-07-28; [§4.0b](./guides/zero-to-operator-test.md)). Enterprise path: Claude Code plugin + project `.mcp.json` (not Copilot). Evidence: repo-a single-repo (`discover`, `index`, text+code search); parent multi-repo (`repo_required`, isolated repo-a/b); `grep` + `status`. Copilot §4.0 remains alternate. |
| 2 | Multi-repo workspace (`repo` explicit) | **Pass (MCP smoke)** — 3 repos; `repo_required` without explicit `repo`. |
| 3 | Text specialist lexical | **Pass (self-dogfood)** — 5/5 text goldens (T5 → `docs/adr/`). alora-plus has no text goldens (code-only profile). |
| 4 | Code specialist lexical | **Pass** — 5/5 self-dogfood C1–C5; alora-plus **13/18** (`goldens-alora.json`). |
| 5 | CLI / MCP ops green | **Pass** — `npm test` green; CLI ops; MCP seven-tool smoke; **`npm run pack:smoke` pass** (tarball consumer path, 2026-07-28). |

**ADR-0017 CLOSEOUT:** `npm run pack:smoke` **pass** — tarball lists all seven tools via `stargate-sdd-mcp`, default bin, and `mcp` subcommand. npm publish remains DEFER.

## First action for a new session

1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).
2. Skim this file + [`README.md`](../README.md) + north-star (Beta = search without LLM).
3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.
4. **Beta lexical exit items 1–5** — human-validated via Claude Code (2026-07-28); re-run [`tools/search-quality/run-goldens.mjs`](../tools/search-quality/run-goldens.mjs) if ranking/index changes. Treat LLM/answer/embeddings and ADR-0016/0018/0019/0020 as DEFER unless they block lexical/MCP install.
5. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive.

### Index alora-plus (optional smoke)

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
```
