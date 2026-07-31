# ADR-0033 — Cross-mount graph name resolution

**Status:** Implemented (in place — Archive closeout pending user authorization)  
**Date:** 2026-07-30  
**Architect:** NOW — improves code-graph neighbors across parent ↔ satellite symbols for the lexical + graph product cut; no DLL, no embeddings.

## Objective

After [ADR-0032](./0032-satellite-mount-extra-walk-roots.md) mounts satellite trees into the parent DB, resolve **calls / depends-on / ProjectReference** edges so `target_id` backfill and `stargate_neighbors` work across WebUI/Services **and** mounted VB/C# symbols — same sqlite, name-resolved graph, **no DLL reading**.

## Context

ADR-0026–0028 deliver lexical graph + unambiguous `target_id` repair + multi-hop neighbors **inside** one repo tree. Mounts add out-of-tree paths into that DB; without cross-mount resolution, plus→classic edges stay dangling and the GenerateClaimForDS demo fails.

Demo pair:

| Side | Path | Symbol |
|------|------|--------|
| Plus | `C:\Repo\alora-plus\AloraWebApp.Services\DataServices\AloraClassicService.cs` | `GenerateClaimForDS` |
| Classic VB | `D:\Compartida\MisRepos\aloraclassic\AloraBP\ClaimGeneration_AloraPlus.vb` | class `GenerateClaim_AloraPlus`, method `GenerateClaimForDS` |

Existing pieces (code SoT): `parseVbnet`, XML `ProjectReference` edges (`parsers/custom/xml.ts`), `backfillUnambiguousTargets`, `stargate_neighbors`. Regression probes: [ADR-0034](./0034-lexical-ranking-refine-and-regression-goldens.md).

**Depends on:** ADR-0032 Phase 5 gate (mounted symbols present in parent DB).

## Decision

1. **Same-DB name resolution** — Prefer extending existing unambiguous `target_id` backfill / edge writers so mounted artifacts participate like in-tree ones (shared `artifacts` / `edges` tables).
2. **VB + C# call edges** — Ensure parsers/enrichers emit `calls` (and related) edges with `target_name` values that can resolve to mounted symbols when names are unambiguous; fix gaps only as needed for the demo and measured probes — no IL/DLL.
3. **ProjectReference basename** — Keep / extend csproj/vbproj `ProjectReference` → basename edges when they help mount topology (e.g. AloraBP ↔ AloraDL); do not require resolving MSBuild full graphs.
4. **Ambiguity** — Preserve ADR-0027 policy: do not invent multi-match resolution; leave dangling when names collide. Document mount-related collisions if observed.
5. **Neighbors demo** — From plus `GenerateClaimForDS` (or the Service method artifact), operators can hop to classic VB `GenerateClaimForDS` / `GenerateClaim_AloraPlus` (or reverse) when edges exist; hops≤3 per ADR-0028 remains valid.
6. **No new MCP tools** — search + neighbors only.

## Non-goals

- DLL / reflection / decompile
- Roslyn or full MSBuild project system
- Semantic/hybrid retrieval, embeddings, answer/messIA
- explore-lite productization beyond existing `hops` (already shipped)
- Method overload disambiguation (G6 DEFER)
- Changing six-tool MCP surface

## Phases

- [x] Phase 1 — Baseline measure: after 0032 mount index, count dangling vs resolved edges involving mount paths; probe GenerateClaimForDS neighbors both directions; record under `tools/search-quality/runs/`
- [x] Phase 2 — Edge emission gaps: smallest parser/enricher fixes so plus↔VB (and BP↔DL if needed) emit resolvable `target_name`s; ProjectReference basename only if evidence requires it
- [x] Phase 3 — Backfill participation: confirm `backfillUnambiguousTargets` / `--repair-targets` resolves cross-mount unambiguous names; unit tests with fixture parent+mount symbols
- [x] Phase 4 — Demo validation: neighbors from `AloraClassicService.GenerateClaimForDS` land on VB `ClaimGeneration_AloraPlus` / `GenerateClaimForDS` (or documented hop path); reverse probe; evidence note in runs/
- [x] Phase 5 — Gate for ADR-0034 mount goldens: document stable artifact ids/paths for golden expectedPath; `npm test` green

### Phase 1 notes (2026-07-30)

- Mount-involved edges: dangling **7023** / resolved **3622** / total **10645** (`adr-0033-baseline.json`).
- Plus method `GenerateClaimForDS` (#50703) emits `calls → GenerateClaimForDS` but **dangling** (name ambiguous across interface + plus + two VB functions) — ADR-0027 leave dangling.
- No edge to `GenerateClaim_AloraPlus` initially: `new AloraBP.GenerateClaim_AloraPlus(...)` used **qualified_name** — csharp.scm gap (fixed Phase 2).

### Phase 2–4 outcome

- **Fix:** `csharp.scm` captures rightmost identifier of `qualified_name` / `generic_name` in `object_creation_expression`.
- **Demo:** neighbors(`50703`, out) → `GenerateClaim_AloraPlus` `#151151` at `mount/AloraBP/ClaimGeneration_AloraPlus.vb`; reverse in → plus method. Evidence: `tools/search-quality/runs/adr-0033-neighbors-demo.mjs`.
- **Stable paths for goldens:** `mount/AloraBP/ClaimGeneration_AloraPlus.vb`; plus `AloraWebApp.Services/DataServices/AloraClassicService.cs`.
- ProjectReference work **not required** for demo (call/new edges suffice).

## Exit criteria

- Unambiguous cross-mount edges resolve `target_id` into mounted artifacts.
- Demo: neighbors (within hops 1–3) connect plus `GenerateClaimForDS` ↔ classic VB claim-generation symbols without DLL.
- No multi-match invention; dangling remains when ambiguous.
- `npm test` green; Phase 1 baseline + Phase 4 evidence files recorded.
- ADR-0034 can add mount goldens against real paths.

## Acceptance criteria (concrete)

| Scenario | Expectation |
|----------|-------------|
| Unambiguous shared symbol name across parent + mount | `target_id` set after index/repair |
| Ambiguous duplicate names | Left dangling (ADR-0027) |
| Neighbors from plus GenerateClaimForDS | Reaches VB claim-generation artifact (direct or ≤3 hops) |
| ProjectReference between mounted projects | Basename edge present when files are indexed; optional for demo if call edges suffice |

## Files likely touched

- `src/specialists/code/parsers/custom/vbnet.ts` / csharp path
- `src/specialists/code/parsers/custom/xml.ts` (ProjectReference)
- `src/specialists/code/enrichers/alora/*` (only if needed)
- `src/infrastructure/sqlite/artifact-store.ts` (backfill — only if mount paths break uniqueness assumptions)
- `test/unit/*` graph/mount fixtures
- `tools/search-quality/runs/adr-0033-*.md` (or .json) evidence

## Validation plan

1. `node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0033`
2. Unit tests for cross-mount backfill fixture
3. `npm test`
4. Live: parent index with mounts → search ids → `stargate_neighbors` demo pair
5. Optional: dangling probe script comparison before/after

## Pending decisions and gaps

### Core pending

- Whether plus→classic is a direct `calls` edge, COM/interop name, or stringly entry that needs a thin enricher — **measure in Phase 1 before inventing edges**.
- Whether ProjectReference work is required for the demo or DEFER after call-name resolution works.

### Open questions

- Name collisions between plus and classic (same method name many times) — may need path-qualified probes in goldens rather than name-only neighbors.
- Should VB `Module`/`Class` qualification change `target_name` emission?

### Nice-to-have

- Auto-mount suggestion from ProjectReference paths (DEFER; config remains explicit in 0032)

## Next-session prompt

1. **Starting state** — ADR-0032 exit gate met (mounted symbols in parent DB). ADR-0033 Pending.
2. **Session objective** — EXECUTE 0033 phases; prioritize GenerateClaimForDS demo neighbors; no DLL.
3. **Core pending** / **Open questions** / **Nice-to-have** — Phase 1 measure before enricher scope.
4. **Exit criteria** — Demo neighbors pass; evidence recorded; ready for ADR-0034 mount goldens.
