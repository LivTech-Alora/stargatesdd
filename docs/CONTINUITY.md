# Continuity — StarGate-SDD session handoff

Use this doc as the first read when starting a new agent/human session on this package.

## Project

| Item | Value |
|------|-------|
| Path | `C:\Repo\StarGate-SDD` |
| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |
| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |
| Operator client priority | **VS Code host + Claude Code extension first** — project `.mcp.json` (`mcpServers`); Cursor and Copilot secondary ([ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); distribution [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md)). |
| **Beta scope (NOW)** | **Search without LLM** — MCP install, multi-repo, text + code **lexical** search, CLI/MCP ops. Lexicographic / lexical quality improvements are in scope. Local LLM, embeddings work, and `stargate_answer` / messIA generation are **DEFER** until post-beta eval. |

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

No pending ADRs. Closed through [0024](./Archive/adr/0024-mcp-response-compact-token-budgets.md) (lean MCP payloads; `detail=full` escape hatch).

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

**Beta:** lexical search validation needs neither Ollama nor messIA. Optional later (DEFER): Ollama for embeddings / query translate; `MESSIA_BASE_URL` for `stargate_answer`.

## Beta exit checklist (NOW — search without LLM)

1. MCP install / config (**VS Code + Claude Code extension first**; Claude Code §4.0b human sign-off **PASS** 2026-07-28; Copilot §4.0 alternate)
2. Multi-repo workspace setup (explicit `repo`; no silent cross-repo)
3. Validate **text** specialist search — lexical / ranked hits; no LLM
4. Validate **code** specialist search — lexical / ranked hits; no LLM
5. CLI / MCP ops green (`init`, `doctor`, `index`, `discover`, `status`)

**DEFER (not beta exit):** local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma); `stargate_answer` / messIA generation; embeddings hybrid / semantic polish; npm publish. Pending ADR LLM notes: [`adr/README.md`](./adr/README.md). See [`.agents/skills/north-star/SKILL.md`](../.agents/skills/north-star/SKILL.md).

## MCP tools + search/answer contract

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full **lexical** index (+ optional embeddings queue — **DEFER** investment); stale path cleanup; omit `specialistIds` → always `text` + applicable `code` (ADR-0016) |
| `stargate_search` | Vertical specialist search; optional `detail: "lean"\|"full"` (default **lean**: omit empties, cap snippets 240 chars, drop hit metadata; **full**: complete domain payload) |
| `stargate_grep` | Raw FTS (no translation); same `detail` flag |
| `stargate_neighbors` | Code symbol graph neighbors; same `detail` flag |
| `stargate_status` | Coverage, embedding queue, provider health |
| `stargate_answer` | Vertical retrieval + messIA synthesis (**DEFER** for Beta — not an exit item) |

**Search contract (Beta):** require `query` + `specialist` (`code` \| `text`); prefer `mode: lexical`. Pass `repo` when multiple repos/index units are present; otherwise expect `repo_required`. Index units prefer MCP client roots when available (ADR-0016); `STARGATE_WORKSPACE_ROOT` remains fallback. Grep stays separate and does not normalize/translate. Semantic/hybrid / answer / QueryNormalizer paths may exist in code — **DEFER** investment until post-Beta LLM eval.

**MCP response format (ADR-0024):** `content[].text` is always **minified JSON**. Retrieval tools (`stargate_search`, `stargate_grep`, `stargate_neighbors`) default to `detail: "lean"` — pass `detail: "full"` to recover the complete domain payload.

## Backlog (next)

**Beta NOW:** lexical search validation + MCP ops (see Beta exit checklist above). Lexicographic / lexical ranking/index improvements that harden exit items 3–4 are in scope. Manual A/B: [ADR-0021](./Archive/adr/0021-search-telemetry-reports.md) **Implemented** (`report search` / `report compare`); **self-dogfood A/B evidence** in [`tools/search-quality/runs/`](../tools/search-quality/runs/) (`before.json`, `after.json`, `ab-analysis.md`).

**No pending ADR queue.** **Closed recently:** 0024, 0023, 0021, 0022, 0019, 0020.

- [ADR-0024](./Archive/adr/0024-mcp-response-compact-token-budgets.md) — **Implemented** (lean MCP payloads; `detail=full`; minified content; `npm test` 220 green)
- [ADR-0021](./Archive/adr/0021-search-telemetry-reports.md) — **Implemented** (Phases 0–2; Phase 3 LLM eval deferred)
- [ADR-0020](./Archive/adr/0020-durable-index-jobs-resume-on-boot.md) — **Implemented** (job/lock + lexical resume-on-boot + docs; Phase 4–5 deferred)
- [ADR-0019](./Archive/adr/0019-workspace-sync-auto-index-policy.md) — **Implemented** (workspace plan/sync/enable + auto-index policy; setup persist)
- `search_global` (explicit multi-repo only; never silent fan-out) — separate from closed ADR-0016
- MCP smoke tests
- **DEFER LLM bucket:** messIA embeddings provider; Ollama / QueryNormalizer / TranslateGemma investment; `stargate_answer` validation/expansion; embedding-queue suppress-when-disabled; semantic/hybrid polish dependent on embeddings — eval later only if worth it
- DB / UI / Docs specialists (beyond `code` + `text`)
- html/css opt-in (registry present; enable via `code.languages`)
- ADR-0013 parking: CLI `search`, alpha fusion, edge evidence JSON, known-callee expansion
- External enricher plugin loader — **deferred**; in-repo registry only until a second real product needs it (no pending ADR)
- Alora database-specialist research is paused and archived; resume only by explicit user request with a new pending ADR
- ADR-0016 Phase 6 manual multi-root smoke — **deferred/cancelled** unless re-authorized
- ADR-0020 Phase 4 FS watcher / Phase 5 detached worker — deferred unless product asks
- ADR-0019 nice-to-have: watch mode / `missing-text+code` — deferred unless product asks

## Constraints

- **KISS** — minimum code that solves the problem
- **Token-first** — lean retrieval payloads; prefer ranked hits over dumps
- **English-only** repo artifacts (code, docs, commits, messages)
- **No MCP tool proliferation** — keep the seven-tool surface unless an ADR says otherwise
- **VS Code host + Claude Code extension first** — primary operator path (`.mcp.json`); Cursor / Copilot secondary

## Session transition (after a milestone / ADR)

Before commit or handoff: use **doc-keeper** (`.cursor/skills/doc-keeper`) and the phase-closure rule. Refresh this file with a four-part next-session block:

1. **Starting state** — tests (`npm test`); ADRs just closed
2. **Session objective** — next pending ADR under `docs/adr/`
3. **Core pending** / **Open questions** / **Nice-to-have**
4. **Exit criteria** — measurable close conditions

## Next-session prompt

1. **Starting state** — ADR-0024 **Implemented** (all Phases 0–3 done). No pending ADRs. Beta exit items 1–5 green. `npm test` 220 green. MCP responses lean by default; `detail: "full"` available on search/grep/neighbors. npm publish still blocked (`npm whoami` → ENEEDAUTH). Local mcp.json leftovers uncommitted — leave alone unless asked. Restart MCP host to pick up lean `dist/` if not already done.
2. **Session objective** — No open ADRs. Next work is user-driven: propose a new ADR (INTAKE) or validate lean payloads in production smoke. Do not start LLM/embeddings work without explicit user request.
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Nice-to-have / DEFER:** status/discover lean trim; `STARGATE_MCP_PRETTY=1`; MCP smoke max-bytes; CLI JSON parity; npm publish when auth ready; 0021 Phase 3 LLM eval; LLM bucket
4. **Exit criteria** — (no pending ADR) — next session define a new exit item

### Beta checklist status (items 1–5)

| # | Item | Status |
|---|------|--------|
| 1 | MCP install / config (VS Code + Claude Code extension first) | **Pass** — programmatic smoke + **Claude Code human sign-off PASS** (Phases 1–6, 2026-07-28; [§4.0b](./guides/zero-to-operator-test.md)) + **VS Code `setup` smoke PASS** (7 tools, 2026-07-28). Primary path: Claude Code extension + project `.mcp.json` (not Copilot). Evidence: repo-a single-repo (`discover`, `index`, text+code search); parent multi-repo (`repo_required`, isolated repo-a/b); `grep` + `status`. Copilot §4.0 / Cursor remain secondary. |
| 2 | Multi-repo workspace (`repo` explicit) | **Pass (MCP smoke)** — 3 repos; `repo_required` without explicit `repo`. |
| 3 | Text specialist lexical | **Pass (self-dogfood)** — 5/5 text goldens (T5 → `docs/adr/`). alora-plus has no text goldens (code-only profile). |
| 4 | Code specialist lexical | **Pass** — 5/5 self-dogfood C1–C5; alora-plus **18/18** (`goldens-alora.json`; triage [`alora-triage-after.md`](../tools/search-quality/runs/alora-triage-after.md)). |
| 5 | CLI / MCP ops green | **Pass** — `npm test` green; CLI ops; MCP seven-tool smoke; **`npm run pack:smoke` pass** (tarball consumer path, 2026-07-28). |

**ADR-0017 closed (2026-07-28):** pack/source distribution sufficient for Beta exit item 1; `npm run pack:smoke` pass. npm publish Phase 2 **DEFER** until registry auth. **`setup`/`init` auto-local:** when run from a built checkout, MCP config uses `node …/dist/adapters/mcp/server.js` (no npm 404); `--npx` forces published entry post-publish.

## First action for a new session

1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).
2. Skim this file + [`README.md`](../README.md) + north-star (Beta = search without LLM).
3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.
4. **Beta lexical exit items 1–5** — human-validated via Claude Code (2026-07-28); VS Code `setup` smoke pass (2026-07-28). Re-run [`tools/search-quality/run-goldens.mjs`](../tools/search-quality/run-goldens.mjs) if ranking/index changes. Treat LLM/answer/embeddings as DEFER unless they block lexical/MCP install. ADR-0019/0020 **Implemented**.
5. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive.

### Index alora-plus (optional smoke)

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
```
