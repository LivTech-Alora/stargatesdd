# Continuity — StarGate-SDD session handoff

Use this doc as the first read when starting a new agent/human session on this package.

## Project

| Item | Value |
|------|-------|
| Path | `C:\Repo\StarGate-SDD` |
| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |
| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |

## Forbidden

- Do **not** read, cite, or depend on **skills-graph** docs (including `docs/Achived` / archive trees there).
- Do **not** introduce a **skills-graph runtime dependency**. StarGate-SDD is standalone.
- Do **not** read, list, or search `docs/Archive/` by default (exclude `docs/Archive/**` on repo-wide search). Exception: user explicitly asks to review historical / archived ideas.
- Do not treat `docs/Archive/` as live architecture truth.

## Closed ADRs (0001–0012)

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

Pending ADRs: [`adr/`](./adr/) — [ADR-0013](./adr/0013-incremental-edges-alora-sql-search.md) (Pending).

## Live docs index

- [`README.md`](./README.md) — docs layout and archive policy
- [`guides/`](./guides/) — operator / config guides
- [`design/`](./design/) — living design notes
- [`messia-api-contract.md`](./messia-api-contract.md) — messIA HTTP contract
- Package overview: [`../README.md`](../README.md)

## How to run

```bash
cd C:\Repo\StarGate-SDD
npm install
npm run build
npm test
npm start          # MCP stdio server (dist/adapters/mcp/server.js)
# or: npm run cli -- discover | index | status
```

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

**Search / answer contract:** require `query` + `specialist` (`code` \| `text`). Pass `repo` when multiple repos are present; otherwise expect `repo_required`. Optional `mode`: `lexical` \| `semantic` \| `hybrid`. Grep stays separate and does not normalize/translate.

## Backlog (next)

- `search_global` (explicit multi-repo only; never silent fan-out)
- Response compact / token budgets
- MCP smoke tests
- messIA embeddings provider (beyond Ollama default)
- DB / UI / Docs specialists (beyond `code` + `text`)
- html/css opt-in (registry present; enable via `code.languages`)

## Constraints

- **KISS** — minimum code that solves the problem
- **Token-first** — lean retrieval payloads; prefer ranked hits over dumps
- **English-only** repo artifacts (code, docs, commits, messages)
- **No MCP tool proliferation** — keep the seven-tool surface unless an ADR says otherwise

## Session transition (after a milestone / ADR)

Before commit or handoff: use **doc-keeper** (`.cursor/skills/doc-keeper`) and the phase-closure rule. Refresh this file with a four-part next-session block:

1. **Starting state** — tests (`npm test`); ADRs just closed
2. **Session objective** — next pending ADR under `docs/adr/`
3. **Core pending** / **Open questions** / **Nice-to-have**
4. **Exit criteria** — measurable close conditions

## Next-session prompt

1. **Starting state** — ADR-0012 archived; ADR-0013 Pending with auto-run index at [`pendig-ideas/plans/plan.md`](./pendig-ideas/plans/plan.md); grill split under `pendig-ideas/`; **explicit “not yet”** for a `db` ADR (2026-07-25); locked (when grill resumes): index schema objects from **all five** `.sqlproj`s, include all stored procedures (`RPT_*` included), always exclude Seeds/Post_Deploy; SoT = `src/`; specialists still `code` \| `text` only
2. **Session objective** — Read [`pendig-ideas/plans/plan.md`](./pendig-ideas/plans/plan.md) → execute **only** Current phase of [ADR-0013](./adr/0013-incremental-edges-alora-sql-search.md). Resume DB grill only if asked — **do not** open a `db` ADR until user says go
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** ADR-0013 Phase 1 — dirty-path edge replace + intra-file artifact reconcile; (DB grill deferred) specialist option (`text` vs thin `db`); retrieval ranking for SP lookup from `alora-plus`
   - **Open questions:** (ADR-0013) dirty path set vs batch inference; (DB grill) retrieval ranking; embeddings budget; Alora naming core vs enricher; EF join via `[Table]` only
   - **Nice-to-have:** ADR-0013 parking lot (messIA embeddings, ANN, alpha fusion); watcher orthogonal to `db`
4. **Exit criteria** — Current phase DoD met; ADR checkboxes + parking lot updated; local commit; `plan.md` Current phase advanced; after Phase 3: push + phase-closure. DB “not yet” stays unless user says go; no silent cross-repo; seven MCP tools unchanged

## First action for a new session

1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).
2. Skim this file + [`README.md`](../README.md).
3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.
4. Read [`pendig-ideas/plans/plan.md`](./pendig-ideas/plans/plan.md) and execute only Current phase of [ADR-0013](./adr/0013-incremental-edges-alora-sql-search.md).
5. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive.

### Index alora-plus (optional smoke)

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
```
