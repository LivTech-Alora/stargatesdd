# ADR-0039 — Lexical text+code result fusion / ranking

**Status:** Implemented  
**Date:** 2026-08-02  
**Implemented:** 2026-08-03  

**Architect: NOW — improves lexical retrieval ranking/fusion for product cut; no LLM / no messIA / no new MCP tools unless strictly required and justified**

## Objective

Give operators a **deterministic StarGate-side** way to merge `text` and `code` (and optionally `db`) lexical hits into one coherent ranked list, so dual-specialist results are comparable and stable — without LLM judges, dual MCP agents, or reopening answer/embeddings work.

## Context

### Problem

Operators routinely need both **code symbols** and **docs/text** for the same question. Today `stargate_search` is strictly vertical: one `specialist` per call (`code` | `text` | `db`). That is correct for isolation (ADR-0002), but:

1. **Scores are not comparable across specialists.** Code uses BM25 + `applyCodeLexicalRanking` (exact-name floors ~24, type boosts); text uses BM25 + `applyTextLexicalRanking` (path/readme heuristics). Raw `score` values must not be sorted together.
2. **Client-side merge is incoherent.** Concatenating two MCP responses, or sorting by each list’s score, produces unstable top-N and specialist skew (often all-code or all-text depending on which list the agent trusts first).
3. **Dual Claude MCP “debate” was REJECTED.** Spawning two agents (or one agent arguing with itself over two specialist dumps) burns tokens, is non-deterministic, and conflicts with the north star (token-first lexical retrieval; no LLM in the product cut). RoI is poor versus fixing fusion inside StarGate once.

### Evidence / assumptions

- Product cut **0025–0038** Implemented; lexical + graph is the operator surface.
- Existing harness: `tools/search-quality/run-goldens.mjs`, `stargate-sdd report search|compare` (ADR-0021).
- SoT for ranking lives in `src/domain/*-lexical-ranking.ts` and `SqliteRetrievalEngine` — fusion must not silently fan out across repos.

### Dependencies

- Keeps vertical `specialist.searchRankedResult` as the leaf retriever (ADR-0002).
- Extends `stargate_search` contract only (six-tool MCP surface; ADR-0025).
- Does **not** depend on QueryNormalizer investment (DEFER; leave current normalize path as-is).

## Decision

1. **Resolve fusion inside StarGate** on the lexical path. Deterministic merge of per-specialist ranked lists for a **single resolved repo** (same `repo` / discovery rules as today — no silent cross-repo).
2. **Primary merge algorithm: Reciprocal Rank Fusion (RRF)** over per-specialist top-N ranks (default `k = 60`). RRF avoids calibrating incompatible BM25/exact-name score spaces. Tie-break: specialist priority `code` > `text` > `db`, then path (POSIX, case-insensitive), then artifact id.
3. **Opt-in contract on existing `stargate_search`** (no new MCP tool):
   - Default: unchanged single-`specialist` vertical search.
   - Fusion: opt-in parameter (implementing session picks one shape; prefer smallest schema delta):
     - **Preferred:** `fuseSpecialists: ("code"|"text"|"db")[]` (min 2, max 3), **or**
     - `fuse: true` meaning default pair `["code","text"]` (db only when explicitly listed).
   - Response: one ranked `results` list; each hit retains provenance `specialist`; set `rankChannel: "fused"` on fused hits (or response-level `fused: true` if lean payload prefers that). Do **not** present raw cross-specialist BM25 as comparable.
4. **Leaf searches stay vertical.** Fusion runs N specialist calls (or shared engine calls) inside the use case, then RRF. Existing single-specialist goldens and ranking tunables remain authoritative for their specialist.
5. **Dogfood before claiming “better.”** Ship automated comparison (dual-specialist baseline vs fused) on real Alora / StarGate repos — see Phases 0 and 3.
6. **Thin Claude skill** that merely documents “call fuse once” is a **non-blocking follow-on**, out of scope for implementation phases here.

## Non-goals

- LLM judge / subagent debate / dual MCP servers for ranking
- `stargate_answer`, messIA, embeddings, semantic/hybrid operator modes
- QueryNormalizer / TranslateGemma investment
- New MCP tool (e.g. `stargate_fuse_search`) unless Phase 1 proves `stargate_search` extension is impossible — default is extend existing tool
- Codegraph aliases or renaming StarGate APIs
- Silent multi-repo fan-out / `search_global` (still backlog)
- Changing single-specialist ranking formulas except as required for stable fusion metadata
- Skills-graph anything

## Phases

- [x] Phase 0 — **Baseline capture (no product change)**  
  Script or documented recipe that, for a fixed query set, dumps single-specialist `code` and `text` (and optional `db`) top-N JSON for the same `repo`/`limit`. Store under `tools/search-quality/runs/` (gitignored) plus a committed fixture schema or golden list. Exit: reproducible dual-specialist baseline files for at least StarGate-SDD (text+code) and alora-plus (code; text if indexed).

- [x] Phase 1 — **Fusion core (pure, unit-tested)**  
  Implement RRF merge in `src/` (e.g. `application/` or `domain/`) with stable tie-break; unit tests for order, determinism, empty lists, duplicate paths across specialists, and priority. Exit: `npm test` covers fusion; no MCP wiring yet.

- [x] Phase 2 — **Wire `SearchUseCase` + MCP/CLI opt-in**  
  Extend `stargate_search` (+ CLI `search` if trivial) with fuse opt-in; force lexical; preserve `repo_required` / `repo_unknown` / `index_not_found`. Default path unchanged. Exit: focused tests + pack/tools.list still six tools; fuse call returns provenance + fused channel.

- [x] Phase 3 — **Dogfood comparison harness**  
  Automated compare: dual-specialist baseline vs fused (same queries). Metrics and “better” definition below. Run on alora-plus, aloradatabase (db+code or db alone vs fuse including db when indexed), and StarGate-SDD docs/code. Exit: scripted smoke exits non-zero on metric regressions; note under `tools/search-quality/runs/` summarizing pass/fail.

- [x] Phase 4 — **Docs, regression, closeout prep**  
  Update operator playbook / MCP instructions (prefer fuse when both docs and symbols matter); ensure existing goldens (`goldens.json`, `goldens-alora.json`) still pass on single-specialist path; refresh CONTINUITY for closeout. Exit: acceptance criteria met; ready for `doc-keeper` / Archive on user authorize.

## Dogfooding / comparison plan

### What “better” means (measurable)

| Criterion | Pass condition |
|-----------|----------------|
| **Determinism** | Same fused query+repo+limit → identical top-N ids/paths on two consecutive runs |
| **Top-N stability** | Fuse does not thrash: ≥80% of top-5 paths stable vs prior fuse run after unrelated no-op reindex warm |
| **Specialist balance** | On queries tagged `expectsBoth`, fused top-10 contains ≥1 `code` and ≥1 `text` hit when both baselines had a relevant hit in their top-10 |
| **No silent cross-repo** | With multi-unit workspace, omit `repo` → still `repo_required`; explicit `repo` never returns other unit paths |
| **No single-specialist regression** | Existing goldens remain pass on default (non-fuse) path |
| **Expected-path utility** | For fixture rows with `expectedPath` / `expectedSpecialist`, fused top-10 hit rate ≥ dual-call “best of either specialist top-10” on the same fixtures (or document justified misses) |

### Method (prefer automated)

1. **Fixtures** — committed JSON under `tools/search-quality/` (e.g. `goldens-fusion.json`) with: `id`, `query`, `repo`, `fuseSpecialists`, optional `expectedPath` / `expectsBoth`, tags.
2. **Baseline mode** — run each specialist separately; record top-N (simulate naive client merge: concatenate code then text, and/or score-sort — both labeled as **rejected baselines** for comparison notes).
3. **Fused mode** — one StarGate fuse call; record top-N + provenance.
4. **Compare** — script prints per-query: baseline vs fused paths, specialist counts, expected-path hit, determinism check. Prefer extending `report compare` **or** a disposable `tools/search-quality/compare-fusion.mjs` (kit stays disposable; core merge stays in `src/`).
5. **Repos** — alora-plus (`STARGATE_CODE_PROFILE=alora`), aloradatabase when `db` indexed, StarGate-SDD for text+code docs queries. Absolute `repo` paths only.

### Example smoke (implementing session may adjust paths)

```powershell
cd C:\Repo\StarGate-SDD
npm test
# After Phase 2–3:
node tools/search-quality/compare-fusion.mjs `
  --goldens tools/search-quality/goldens-fusion.json `
  --repo C:/Repo/alora-plus `
  --repo C:/Repo/StarGate-SDD
```

## Exit criteria

1. Opt-in lexical fusion available on `stargate_search` (or documented equivalent extension); default single-specialist unchanged.
2. RRF (or approved equal-KISS alternative recorded in this ADR) is deterministic and unit-tested.
3. Dogfood compare script green on agreed fixtures; “better” table criteria met or gaps owned under Pending.
4. Six MCP tools remain; no answer/embeddings/messIA surface changes.
5. Existing single-specialist goldens still pass.
6. Rollback stance documented and workable (below).

## Acceptance criteria and rollback

**Accept when:** Phases 0–4 exit criteria hold; `npm test` green; fusion dogfood smoke green; no north-star violations.

**Rollback:** Fusion is **opt-in**. If live dogfood regresses operator workflows, disable fuse via schema default / ignore fuse params (feature off) without reverting single-specialist ranking. Pure merge module can remain unused. No DB migration expected — if any accidentally added, document revert.

## Pending decisions and gaps

**Batch plan:** sole live Pending ADR at EXECUTE start (portfolio verified 2026-08-03). **Implemented 2026-08-03** — all kickoff items resolved as recorded above; phases 0–4 complete.

### Core pending (resolved at execute kickoff 2026-08-03)

- **Schema:** both `fuseSpecialists: ("code"|"text"|"db")[]` (min 2, max 3) and `fuse: true` → default `["code","text"]`. `specialist` required only when fuse is off.
- **`db` default:** never included unless explicitly listed in `fuseSpecialists`.
- **`fusionScore`:** RRF sum stored as hit `score` + `metadata.fusionScore` in full detail; lean keeps `score` / `rankChannel` and drops metadata.

### Open questions (resolved at execute kickoff 2026-08-03)

1. **RRF `k=60`** — shipped as default; Phase 3 “better” table PASS (F1–F7).
2. **Dedup:** collapse same path (POSIX, case-insensitive) to one hit; primary specialist by priority `code` > `text` > `db`; `metadata.fusedSpecialists` lists all contributors (full detail).
3. **CLI:** first-class `--fuse` / `--fuse-specialists` shipped in the same ADR.
4. **Dogfood repos OK** — warm indexes used for `C:\Repo\alora-plus`, `C:\Repo\StarGate-SDD`, `C:\Repo\aloradatabase`.

### Nice-to-have

- Operator one-liner in `instructions.ts` playbook — **done**.
- Thin Claude skill (docs only) pointing at fuse — follow-on, non-blocking.
- Extend `report compare` to understand fused runLabels — only if disposable script is insufficient (compare-fusion.mjs sufficient).

## Risks

- **Score mythology:** callers may still sort fused results with leftover BM25 fields — mitigate by clear `rankChannel` / docs.
- **Latency:** N specialist searches per fuse call — keep N≤3; same repo only.
- **Text-poor alora-plus:** fuse balance metrics may need StarGate-SDD + docs-heavy fixtures more than plus alone.
- **Scope creep:** do not reopen QueryNormalizer or answer “to improve fuse.”

## Next-session prompt

1. **Starting state** — ADR-0039 **Implemented** (RRF fuse on `stargate_search`; dogfood F1–F7 PASS; `npm test` 393). No live Pending ADRs in batch after Archive move.

2. **Session objective** — Operator smoke fuse on VS Code + Claude Code if desired; otherwise pick next backlog item (DEFER LLM / template swap / G6) only with explicit OK.

3. **Core pending** / **Open questions** / **Nice-to-have** — Thin Claude fuse skill (docs-only follow-on). Self-dogfood text goldens T1/T2/T5 drift (pre-existing; not fuse regression).

4. **Exit criteria** — N/A for this ADR (closed).
