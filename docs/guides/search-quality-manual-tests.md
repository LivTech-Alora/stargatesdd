# Search quality — manual lexical tests (ADR-0021)

Operator harness for **manual A/B** of lexical text and code search. Phase 0 (sqlite3) remains valid; Phase 1 adds lean retrieval telemetry tags and `stargate-sdd report search`.

**ADR:** [ADR-0021](../Archive/adr/0021-search-telemetry-reports.md)  
**Disposable campaign kit:** [`../../tools/search-quality/`](../../tools/search-quality/) (safe to delete after A/B)  
**Prerequisite install/smoke:** [`install-from-scratch.md`](./install-from-scratch.md) · [`zero-to-operator-test.md`](./zero-to-operator-test.md)  
**Beta rule:** search **without LLM** — no Ollama or `stargate_answer` required. MCP search is **lexical only** (ADR-0025). messIA is permanently deprecated.

## Goal

Capture a repeatable **before** baseline and an **after** run (index/ranking change) so you can compare hit quality for a fixed golden query set.

## Layout reminder

| Role | Example | Notes |
|------|---------|--------|
| Workspace under test | `<repos>\MyWorkspace` or a single repo root | Telemetry DB lives here |
| Telemetry DB | `<workspace>/.StarGate-SDD/telemetry.sqlite` | Workspace-scoped (ADR-0006) |
| Per-repo index | `<repo>/.StarGate-SDD/index.sqlite` | Not the report source |
| Text exclusions (optional) | `<repo>/.StarGate-SDD/text-exclude.json` | Per-repo path prefixes; hard-skip text + code index (ADR-0022 / ADR-0029); see [install-from-scratch](./install-from-scratch.md#52-path-excludes) |
| Disposable kit | `tools/search-quality/` | Goldens, checklist, local `runs/` dumps |

Confirm the roots match the workspace you will query: run `stargate-sdd status --brief` from it (`roots=<tier>`), or check `stargate_status`.

## Contract for every golden query

Always pass:

- `"specialist": "text"` or `"code"` (or `"db"` when that unit was indexed with `db`)
- `"repo": "<absolute-or-discovered-repo-path>"` when more than one repo is present
- A fixed `"limit"` (recommend `10`)

MCP search mode is lexical-only after ADR-0025 (no hybrid/semantic operator modes).

Optional Phase 1 training tags (stored on retrieval telemetry):

- `runLabel` — e.g. `before` / `after`
- `goldenId` — e.g. `T1` / `C1`
- `expectedPath` — path substring for later hit-rate summary
- `operatorNote` — free text ≤200 chars

Do **not** use answer/embeddings paths for Beta evidence.

Example MCP args:

```json
{
  "query": "<golden query text>",
  "specialist": "code",
  "repo": "<repos>/MyRepo",
  "mode": "lexical",
  "limit": 10,
  "runLabel": "before",
  "goldenId": "C1",
  "expectedPath": "Controllers/",
  "operatorNote": "expect primary controller near top"
}
```

## Before / after procedure

1. **Index ready** — `stargate_status` shows `lexicalReady: true` for the target repo(s).
2. **Optional snapshot** — copy `telemetry.sqlite` (and note a wall-clock time) as `telemetry.before.sqlite`.
3. **Run golden set** — execute every query once with tags (`runLabel=before`); fill [`tools/search-quality/goldens.json`](../../tools/search-quality/goldens.json) and run via MCP `stargate_search`, or:

```powershell
node tools/search-quality/run-goldens.mjs --run-label before
# Alora-plus baseline:
node tools/search-quality/run-goldens.mjs --run-label before --goldens tools/search-quality/goldens-alora.json --repo <repos>/alora-plus
```

Flags: `--goldens <path>` (alternate golden file), `--repo <path>` (override `contract.repo`).
4. **Apply change** — ranking, index, profile, or config under test; reindex if needed.
5. **Run golden set again** — same queries, same `mode`/`limit`/`repo`, `runLabel=after`.
6. **Export / compare** — use CLI report (below) or sqlite3. Prefer JSON for agent analysis.

## CLI report (Phase 1)

```powershell
stargate-sdd report search --format json --workspace <repos>\MyWorkspace --mode lexical --run-label before --limit 100
stargate-sdd report search --format md --workspace <repos>\MyWorkspace --mode lexical --specialist code --limit 50
```

Flags: `--format json|md`, `--workspace`, `--since <iso>`, `--mode`, `--specialist`, `--run-label`, `--limit`.

The command flushes the live telemetry sink when available, then reads `events` only (does not use unused `queries` table).

JSON includes `summary` (`bySpecialist`, `byGoldenId`, `avgDurationMs`, `expectedPathHitRate` when `expectedPath` was tagged) plus per-event parsed payloads with `topHits` (max 5, no bodies).

### What an agent can do with the export

- Diff before/after top paths per `goldenId`
- Spot empty or wrong-type result sets via `hitTypes` / `rankChannelCounts`
- Propose ranking, indexing, or config changes grounded in paths — not LLM judge scores

Dump exports under `tools/search-quality/runs/` during a campaign (gitignored).

## Structured A/B compare (Phase 2)

After exporting `before.json` / `after.json` from `report search`:

```powershell
stargate-sdd report compare --before tools/search-quality/runs/before.json --after tools/search-quality/runs/after.json --format md
stargate-sdd report compare --before tools/search-quality/runs/before.json --after tools/search-quality/runs/after.json --format json
```

Output is a **structured before/after dump**: hit-rate delta, per-`goldenId` status (`improved` | `regressed` | `unchanged_pass` | `unchanged_fail` | `added` | `removed`), and top paths. No LLM scoring.

Optional lean fixture from the disposable runner (campaign notes; not an input to `report compare`):

```powershell
node tools/search-quality/run-goldens.mjs --run-label before --out tools/search-quality/runs/fixture-before.json
```

## Golden queries — text specialist

Fill placeholders for the workspace under test. Keep the list short (5–10) and stable across A/B runs. Mirror into `tools/search-quality/goldens.json` when using the disposable kit.

| ID | Query | Expected signal (operator note) | Notes |
|----|-------|----------------------------------|-------|
| T1 | `token-first hybrid retrieval` | Top hit should be `README.md` tagline | Package README |
| T2 | `Search telemetry reports lexical A/B` | `docs/Archive/adr/0021-search-telemetry-reports.md` | ADR-0021 |
| T3 | `zero-to-operator-test VS Code first` | `docs/guides/zero-to-operator-test.md` | Operator walkthrough |
| T4 | `manual lexical tests runLabel goldenId` | `docs/guides/search-quality-manual-tests.md` | This guide |
| T5 | `one SQLite DB per repo index.sqlite` | `docs/adr/` (0016/0020/0022) | Pending ADRs outrank CONTINUITY table row |

## Golden queries — code specialist

| ID | Query | Expected signal (operator note) | Notes |
|----|-------|----------------------------------|-------|
| C1 | `SearchUseCase` | `src/application/search.ts` definition | Vertical search |
| C2 | `runReportSearch` | `src/adapters/cli/report-search.ts` | CLI report |
| C3 | `buildRetrievalPayload` | `src/infrastructure/telemetry/retrieval-payload.ts` | Telemetry enrich |
| C4 | `createStarGateContext` | `src/infrastructure/composition.ts` | Composition root |
| C5 | `resolveRootsFromLocation` | `src/domain/index-unit.ts` | Location-derived root resolution (ADR-0057) |

**Alora-plus example starters** (optional; replace when testing that repo): use known symbols from ADR-0015 goldens / mounts smoke. Always use lexical search (no answer/embeddings).

## sqlite3 cheat sheet (still valid)

Requires `sqlite3` on PATH. Adjust the DB path.

```powershell
$Tel = "<repos>\MyWorkspace\.StarGate-SDD\telemetry.sqlite"
sqlite3 $Tel ".schema events"
```

### Recent retrieval events

```sql
SELECT id, ts, specialist, repo, duration_ms, payload_json
FROM events
WHERE type = 'retrieval'
ORDER BY id DESC
LIMIT 20;
```

### Lexical-only events (payload mode)

```sql
SELECT id, ts, specialist,
       json_extract(payload_json, '$.mode') AS mode,
       json_extract(payload_json, '$.query') AS query,
       json_extract(payload_json, '$.resultCount') AS result_count,
       json_extract(payload_json, '$.runLabel') AS run_label,
       json_extract(payload_json, '$.goldenId') AS golden_id,
       duration_ms
FROM events
WHERE type = 'retrieval'
  AND json_extract(payload_json, '$.mode') = 'lexical'
ORDER BY id DESC
LIMIT 50;
```

### Count by specialist (session window)

```sql
SELECT specialist, COUNT(*) AS n, AVG(duration_ms) AS avg_ms
FROM events
WHERE type = 'retrieval'
  AND ts >= '2026-07-27T00:00:00'   -- set your before/after window
GROUP BY specialist;
```

### Note on unused tables

Schema may include `queries`, `answers`, `provider_calls`. Search records into **`events`** only. Prefer `stargate-sdd report search` or query `events`; do not assume `queries` is populated.

## Recording sheet (copy per run)

| Run | Date | Workspace | Index / commit note | Failures / surprises |
|-----|------|-----------|---------------------|----------------------|
| before | | | | |
| after | | | | |

Per-query notes: ID → top 3 paths → pass/fail vs expected signal. Or use [`tools/search-quality/run-checklist.md`](../../tools/search-quality/run-checklist.md).

## Ranking tunables

Text specialist lexical re-ranking knobs (archive penalty, path-token boost, README boost, FTS fetch window) live in code, not `config.ts` or env vars — see [`src/domain/text-lexical-ranking.ts`](../../src/domain/text-lexical-ranking.ts). Change them intentionally with unit tests when re-running golden A/B campaigns.

## Out of scope for this guide

- LLM-as-judge, dashboards, or auto scoring beyond expectedPath hit/miss (ADR-0021 Phase 3 — deferred)
- Answer / provider metrics
- Embeddings / deferred semantic quality
- New MCP tools

## Related

- [ADR-0021](../Archive/adr/0021-search-telemetry-reports.md)
- [ADR-0006](../Archive/adr/0006-telemetry-sqlite-sink.md) (telemetry sink — Archive citation)
- [install-from-scratch.md](./install-from-scratch.md)
- [zero-to-operator-test.md](./zero-to-operator-test.md)
- [`tools/search-quality/README.md`](../../tools/search-quality/README.md)
