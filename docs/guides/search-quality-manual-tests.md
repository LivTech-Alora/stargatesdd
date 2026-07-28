# Search quality — manual lexical tests (ADR-0021 Phase 0)

Operator harness for **manual A/B** of lexical text and code search. No new CLI is required to start: use MCP `stargate_search` (or equivalent) with `mode: lexical`, then inspect workspace telemetry with `sqlite3`.

**ADR:** [ADR-0021](../adr/0021-search-telemetry-reports.md)  
**Prerequisite install/smoke:** [`zero-to-operator-test.md`](./zero-to-operator-test.md)  
**Beta rule:** search **without LLM** — no Ollama, messIA, or `stargate_answer` required.

## Goal

Capture a repeatable **before** baseline and an **after** run (index/ranking change) so you can compare hit quality for a fixed golden query set.

Phase 1 will add `stargate-sdd report search` (JSON|MD). Until then, use the sqlite3 cheat sheet below plus notes from MCP responses.

## Layout reminder

| Role | Example | Notes |
|------|---------|--------|
| Workspace under test | `C:\Repos\MyWorkspace` or a single repo root | Telemetry DB lives here |
| Telemetry DB | `<workspace>/.StarGate-SDD/telemetry.sqlite` | Workspace-scoped (ADR-0006) |
| Per-repo index | `<repo>/.StarGate-SDD/index.sqlite` | Not the report source |

Confirm MCP / CLI `STARGATE_WORKSPACE_ROOT` (or discovery cwd) matches the workspace you will query.

## Contract for every golden query

Always pass:

- `"mode": "lexical"`
- `"specialist": "text"` or `"code"`
- `"repo": "<absolute-or-discovered-repo-path>"` when more than one repo is present
- A fixed `"limit"` (recommend `10`)

Do **not** use hybrid/semantic modes for Beta evidence.

Example MCP args:

```json
{
  "query": "<golden query text>",
  "specialist": "code",
  "repo": "C:/Repos/MyRepo",
  "mode": "lexical",
  "limit": 10
}
```

## Before / after procedure

1. **Index ready** — `stargate_status` shows `lexicalReady: true` for the target repo(s).
2. **Optional snapshot** — copy `telemetry.sqlite` (and note a wall-clock time) as `telemetry.before.sqlite`.
3. **Run golden set** — execute every query in the tables below once; record top hit paths/scores from the MCP response (Phase 0) and/or leave events in telemetry.
4. **Apply change** — ranking, index, profile, or config under test; reindex if needed.
5. **Run golden set again** — same queries, same `mode`/`limit`/`repo`.
6. **Compare** — top-N path overlap, obvious misses, latency from `events.duration_ms`. Prefer the copied before DB vs current DB with the queries below.

## Golden queries — text specialist

Fill placeholders for the workspace under test. Keep the list short (5–10) and stable across A/B runs.

| ID | Query | Expected signal (operator note) | Notes |
|----|-------|----------------------------------|-------|
| T1 | `_TODO: phrase from README / guide_` | Top hit should be that doc path | Prefer unique phrases |
| T2 | `_TODO: ADR or design keyword_` | Design/docs hit | |
| T3 | `_TODO: operator guide title fragment_` | Guide markdown | |
| T4 | `_TODO_` | | |
| T5 | `_TODO_` | | |

## Golden queries — code specialist

| ID | Query | Expected signal (operator note) | Notes |
|----|-------|----------------------------------|-------|
| C1 | `_TODO: type or symbol name_` | Definition / primary file near top | |
| C2 | `_TODO: distinctive method or API string_` | Call-site or definition | |
| C3 | `_TODO: config key or env name_` | Config / composition hit | |
| C4 | `_TODO_` | | |
| C5 | `_TODO_` | | |

**Alora-plus example starters** (optional; replace when testing that repo): see lexical examples in [`zero-to-operator-test.md`](./zero-to-operator-test.md) and ADR-0015 notes (e.g. controller / SQL call-site terms). Always keep `"mode": "lexical"`.

## sqlite3 cheat sheet (Phase 0)

Requires `sqlite3` on PATH. Adjust the DB path.

```powershell
$Tel = "C:\Repos\MyWorkspace\.StarGate-SDD\telemetry.sqlite"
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

Schema may include `queries`, `answers`, `provider_calls`. Search today records into **`events`** only. Phase 0 reports should query `events`. Phase 1 may enrich `payload_json`; do not assume `queries` is populated.

### After Phase 1 (preview)

When implemented: `stargate-sdd report search --format json|md` will summarize the same store. Until then, export manually:

```powershell
sqlite3 -json $Tel "SELECT id, ts, specialist, duration_ms, payload_json FROM events WHERE type = 'retrieval' ORDER BY id DESC LIMIT 100;" > retrieval-latest.json
```

## Recording sheet (copy per run)

| Run | Date | Workspace | Index / commit note | Failures / surprises |
|-----|------|-----------|---------------------|----------------------|
| before | | | | |
| after | | | | |

Per-query notes: ID → top 3 paths → pass/fail vs expected signal.

## Out of scope for this guide

- LLM-as-judge or auto scoring (ADR-0021 Phase 3 — DEFER)
- Answer / provider metrics
- Hybrid/semantic quality
- New MCP tools

## Related

- [ADR-0021](../adr/0021-search-telemetry-reports.md)
- [ADR-0006](../Archive/adr/0006-telemetry-sqlite-sink.md) (telemetry sink — Archive citation)
- [zero-to-operator-test.md](./zero-to-operator-test.md)
