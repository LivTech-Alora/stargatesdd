# Continuity — StarGate-SDD session handoff

Use this doc as the first read when starting a new agent/human session on this package.

## Project

| Item | Value |
|------|-------|
| Path | `C:\Repo\StarGate-SDD` |
| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |
| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |
| Operator client priority | **VS Code first** — defaults, setup, docs, manual validation; Cursor and Claude Code secondary ([ADR-0017](./adr/0017-operator-distribution-npx-init.md), [ADR-0018](./adr/0018-interactive-setup-multi-client-mcp.md)). |

## Forbidden

- Do **not** read, cite, or depend on **skills-graph** docs (including `docs/Achived` / archive trees there).
- Do **not** introduce a **skills-graph runtime dependency**. StarGate-SDD is standalone.
- Do **not** read, list, or search `docs/Archive/` by default (exclude `docs/Archive/**` on repo-wide search). Exception: user explicitly asks to review historical / archived ideas.
- Do not treat `docs/Archive/` as live architecture truth.

## Closed ADRs (0001–0014)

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

Pending ADRs:

- [0015 — alora-plus code manual validation](./adr/0015-alora-plus-code-manual-validation.md) (closeout / review)
- [0016 — MCP roots and multi-folder index units](./adr/0016-mcp-roots-multi-folder-index-units.md) (**after** 0017 + 0018; VS Code-first roots validation)
- [0017 — operator distribution: npm / npx / init](./adr/0017-operator-distribution-npx-init.md) (Phases 1/3/4/5 + **2b docs done**; **Phase 2 publish blocked**; CLOSEOUT after publish + VS Code smoke)
- [0018 — interactive setup & multi-client MCP](./adr/0018-interactive-setup-multi-client-mcp.md) (`stargate-sdd setup`; VS Code-first onboarding)
- [0019 — workspace sync & auto-index policy](./adr/0019-workspace-sync-auto-index-policy.md) (post-install; CLI `.code-workspace` fallback; depends on 0016)

## Live docs index

- [`README.md`](./README.md) — docs layout and archive policy
- [`guides/`](./guides/) — operator / config guides (incl. [`publish-npm.md`](./guides/publish-npm.md))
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

Optional: Ollama for embeddings / query translate; `MESSIA_BASE_URL` for `stargate_answer`.

## MCP tools + search/answer contract

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full index + embeddings; stale path cleanup |
| `stargate_search` | Vertical specialist search |
| `stargate_grep` | Raw FTS (no translation) |
| `stargate_neighbors` | Code symbol graph neighbors |
| `stargate_status` | Coverage, embedding queue, provider health |
| `stargate_answer` | Vertical retrieval + messIA synthesis |

**Search / answer contract:** require `query` + `specialist` (`code` \| `text`). Pass `repo` when multiple repos are present; otherwise expect `repo_required`. Optional `mode`: `lexical` \| `semantic` \| `hybrid`. Hybrid responses may include `semanticSkipped` and `embeddingsCoverage`; hits may include lean `rankChannel` (`lexical` \| `semantic` \| `fused`). Grep stays separate and does not normalize/translate.

## Backlog (next)

Recommended ADR order: **0017** (2b + publish) → **0018** (setup) → **0016** (roots) → **0019** (workspace/auto-index).

- [ADR-0017](./adr/0017-operator-distribution-npx-init.md) — Phase 2b docs done; Phase 2 npm publish; CLOSEOUT
- [ADR-0018](./adr/0018-interactive-setup-multi-client-mcp.md) — `stargate-sdd setup` wizard + multi-client MCP
- [ADR-0016](./adr/0016-mcp-roots-multi-folder-index-units.md) — MCP roots / multi-folder index units
- [ADR-0019](./adr/0019-workspace-sync-auto-index-policy.md) — workspace plan/sync/enable + auto-index policy
- ADR-0015 closeout (independent)
- `search_global` (explicit multi-repo only; never silent fan-out) — separate from ADR-0016
- Response compact / token budgets
- MCP smoke tests
- messIA embeddings provider (beyond Ollama default)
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

1. **Starting state** — ADR-0017 Phases 1/3/4/5 + **Phase 2b** done (VS Code-first README, zero-to-operator, publish-npm smoke steps). Phase 2 npm publish **blocked on auth**. ADR-0018/0019 **approved, pending implementation**. ADR-0016 parked until after 0017+0018. `init` default client remains Cursor until ADR-0018. `npm test` green.
2. **Session objective** — **ADR-0017 Phase 2:** `npm login`, `npm publish --access public`, VS Code MCP smoke via `npx`; manual operator verify per publish-npm; then CLOSEOUT 0017. Next session after publish: **ADR-0018 Phase 1–2** (`setup` skeleton). Do not start 0016/0019 until scheduled.
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** npm auth + publish; manual VS Code smoke (pre/post publish); then ADR-0018 setup wizard
   - **Open questions:** global init omit `STARGATE_WORKSPACE_ROOT` (0018 Phase 5); VS Code `code --add-mcp` vs profile fallback; transitional project env until ADR-0016
   - **Nice-to-have:** ADR-0018 dry-run; Marketplace (deferred)
4. **Exit criteria** — `npm view stargate-sdd` succeeds; VS Code MCP connects via `npx` without clone; ADR-0017 archived; ADR-0018 ready for Phase 1 execution

## First action for a new session

1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).
2. Skim this file + [`README.md`](../README.md).
3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.
4. Resume pending ADR-0017 Phase 2 publish + VS Code smoke (primary); ADR-0015 closeout if user requests; ADR-0018 after 0017 publish.
5. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive.

### Index alora-plus (optional smoke)

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
```
