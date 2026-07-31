# ADR-0034 — Lexical ranking refine + regression goldens

**Status:** Implemented (in place — Archive closeout pending user authorization)  
**Date:** 2026-07-30  
**Architect:** NOW — protects and improves lexical retrieval quality for the product cut; adds regression goldens for alora-plus and classic-mount probes (no LLM).

## Objective

Tune **code lexical ranking** with measured probes (building on exact-name base + type-name boost already landed), and ship a **regression suite**: existing alora-plus goldens must not regress; new mount probes cover satellite symbols and the GenerateClaimForDS neighbors demo after [ADR-0032](./0032-satellite-mount-extra-walk-roots.md) / [ADR-0033](./0033-cross-mount-graph-resolution.md).

## Context

G3 ranking tweak (commit context: exact-name base score + type-artifact boost in `code-lexical-ranking`) already lifts interface/type queries (e.g. `IOasisEService` #1). Further changes need **evidence**, not intuition.

Harness (code SoT):

- `src/domain/code-lexical-ranking.ts` — `CODE_LEXICAL_RANKING` tunables
- `tools/search-quality/goldens-alora.json` — 18 alora-plus code goldens (ADR-0015)
- `tools/search-quality/run-goldens.mjs` — disposable runner
- `tools/search-quality/runs/g3-verify-ranking.cjs` — ranking verify helper

Mount demo paths (for new probes):

- Plus: `AloraClassicService.GenerateClaimForDS`
- Classic: `GenerateClaim_AloraPlus.GenerateClaimForDS` in `ClaimGeneration_AloraPlus.vb`

**Depends on:** ranking refine phases can start anytime; **mount golden probes require 0032 (+ 0033 for neighbors assertions)**.

## Decision

1. **Evidence-first ranking** — Any further `CODE_LEXICAL_RANKING` change requires before/after probes (self-dogfood and/or alora-plus). No drive-by constant churn.
2. **Preserve plus goldens** — `goldens-alora.json` remains the non-regression bar (18/18 or documented recalibration with reason).
3. **New golden file (or section)** — e.g. `goldens-alora-mounts.json` (or clearly marked section) for:
   - Lexical: `GenerateClaimForDS`, `GenerateClaim_AloraPlus`, ClaimGeneration path expectations under parent `repo`
   - Optional neighbor probe checklist (script or manual) asserting VB landing after 0033
4. **Regression plan (mandatory)** — Document and run:
   - `npm test`
   - alora-plus goldens via `run-goldens.mjs`
   - mount goldens after mounts indexed
   - neighbors demo pair (plus ↔ VB)
5. **Scope cap** — Prefer tunable tweaks and probe scripts over new ranking subsystems or FTS tokenizer work (tokenizer stays DEFER).

## Non-goals

- Custom FTS tokenizer / camelCase split (DEFER)
- Semantic/hybrid/embeddings ranking
- Replacing BM25 wholesale
- Expanding MCP tools
- Recalibrating goldens without recorded before/after evidence

## Phases

- [x] Phase 1 — Baseline: re-run `goldens-alora.json` + G3 verify; record snapshot under `tools/search-quality/runs/` (pre-refine)
- [x] Phase 2 — Ranking refine (optional): only if Phase 1 / dogfood shows a concrete bury; smallest tunable change; before/after compare; plus goldens still pass
- [x] Phase 3 — Mount lexical goldens: add probes for GenerateClaimForDS / GenerateClaim_AloraPlus / ClaimGeneration path (requires 0032 index); runner wired
- [x] Phase 4 — Mount graph regression: checklist or script for neighbors demo (requires 0033); fail closed if VB target missing
- [x] Phase 5 — Docs + CONTINUITY: regression recipe (commands, env `STARGATE_CODE_PROFILE=alora`, parent repo, mounts); `npm test` green

### Phase notes (2026-07-30)

- Phase 1 baseline after mounts: **17/18** — D2 `SummaryRepository` buried at ~#14 by jqGrid/Procedures noise (mount corpus IDF shift).
- Phase 2: inject exact-name floor for **long query tokens** (`exactNameTokenMinLength: 10`) in `sqlite-retrieval` — D2 → **18/18**; evidence in `runs/adr-0034-goldens-alora.json`.
- Phase 3: `goldens-alora-mounts.json` **3/3**.
- Phase 4: `runs/adr-0034-neighbors-regression.mjs` PASS (50703 ↔ 151151).
- Guide: `docs/guides/satellite-mounts.md`.

## Exit criteria

- alora-plus lexical goldens do not regress (18/18 or explicitly recalibrated with evidence).
- Mount lexical probes pass against parent index with AloraBP mounted.
- Neighbors demo pair documented and verified after 0033.
- Any ranking constant change has before/after evidence in `tools/search-quality/runs/`.
- `npm test` green; no embeddings/answer work.

## Acceptance criteria (concrete)

| Scenario | Expectation |
|----------|-------------|
| `run-goldens.mjs` + `goldens-alora.json` | Pass (non-regression) |
| Mount golden `GenerateClaimForDS` | Top hits include ClaimGeneration VB and/or plus Service as specified per probe |
| Neighbors demo | Plus GenerateClaimForDS ↔ VB claim-generation symbols (per 0033 exit) |
| Ranking tweak absent | ADR may close Phase 2 as skipped if no evidence of bury — still ship mount goldens |

## Files likely touched

- `src/domain/code-lexical-ranking.ts` (only if Phase 2 fires)
- `test/unit/*ranking*` (if tunables change)
- `tools/search-quality/goldens-alora.json` (recalibrate only with evidence)
- `tools/search-quality/goldens-alora-mounts.json` (new)
- `tools/search-quality/run-goldens.mjs` / README note
- `tools/search-quality/runs/adr-0034-*.md` evidence
- `docs/CONTINUITY.md` / search-quality guide snippet

## Validation plan

1. `node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0034`
2. `npm test`
3. `node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora.json --repo C:/Repo/alora-plus`
4. Mount goldens after 0032/0033 index
5. Neighbors manual/scripted demo for GenerateClaimForDS pair

## Regression test plan (summary)

| Layer | Command / check | Gate |
|-------|-----------------|------|
| Unit | `npm test` | Always |
| Plus lexical | `run-goldens.mjs` + `goldens-alora.json` | Always before close |
| Mount lexical | `goldens-alora-mounts.json` (or equiv.) | After 0032 |
| Mount graph | Neighbors GenerateClaimForDS ↔ VB | After 0033 |
| Ranking A/B | Optional `report compare` / g3 verify | If Phase 2 changes constants |

## Pending decisions and gaps

### Core pending

- Whether Phase 2 ranking work is needed or skipped (evidence-gated).
- Golden file layout: separate JSON vs section inside `goldens-alora.json`.

### Open questions

- Should neighbor probes be automated in CI or operator-only scripts? (Prefer disposable script under `tools/search-quality/runs/` — KISS.)
- Exact `expectedPath` substrings once path identity from 0032 is fixed.

### Nice-to-have

- Wire goldens into a single npm script alias (optional)

## Next-session prompt

1. **Starting state** — Prefer after 0032 (and 0033 for Phase 4). Phase 1–2 may run earlier for plus-only.
2. **Session objective** — EXECUTE 0034; protect plus goldens; add mount probes; verify demo pair.
3. **Core pending** / **Open questions** / **Nice-to-have** — Path encoding from 0032 for expectedPath; skip Phase 2 if no bury evidence.
4. **Exit criteria** — Regression table green; CONTINUITY recipe updated.
