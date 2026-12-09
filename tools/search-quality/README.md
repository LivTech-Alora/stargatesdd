# Search quality harness (disposable)

**Safe to delete this folder** after the Beta lexical A/B campaign.

This kit is **not** part of the published npm package (`package.json` `files` is dist-only aside from README / uninstall). It only helps operators run manual training with the permanent core:

- Lean retrieval telemetry (`topHits`, tags) from `stargate_search`
- CLI export: `stargate-sdd report search --format json|md`
- CLI A/B dump: `stargate-sdd report compare --before … --after …`

## Contents

| Path | Purpose |
|------|---------|
| `goldens.json` | Self-dogfood golden queries (T1…T5 / C1…C5) |
| `goldens-alora.json` | alora-plus code golden queries (A/S/SE/D/U ids) |
| `goldens-fusion.json` | ADR-0039 fusion fixtures (F1…F7) |
| `run-goldens.mjs` | Disposable runner — `--run-label`, `--goldens`, `--repo`, `--out` |
| `dump-fusion-baseline.mjs` | ADR-0039 Phase 0 single-specialist baseline dumps |
| `compare-fusion.mjs` | ADR-0039 Phase 3 baseline vs RRF fuse compare (exit non-zero on fail) |
| `run-checklist.md` | Before/after recording sheet |
| `agent-output/scratch/search-quality/<run-id>/` | Local raw dumps (gitignored by `agent-output/.gitignore`) |
| `agent-output/artifacts/search-quality/<id>/` | Kept comparison summaries (`index.jsonl`) |

## How to run

1. Fill `goldens.json` for the workspace under test.
2. Ensure the target repo is indexed (`stargate_status` → `lexicalReady`).
3. Run each golden via MCP `stargate_search` with `mode: "lexical"` plus tags, **or** the disposable runner:

```powershell
node tools/search-quality/run-goldens.mjs --run-label before --out agent-output/scratch/search-quality/manual/fixture-before.json
```

4. Apply ranking/index change; re-run with `"runLabel": "after"` (and optional `--out`).
5. Export telemetry reports:

```powershell
stargate-sdd report search --format json --workspace <workspace> --mode lexical --run-label before --limit 100 > agent-output/scratch/search-quality/manual/before.json
stargate-sdd report search --format json --workspace <workspace> --mode lexical --run-label after --limit 100 > agent-output/scratch/search-quality/manual/after.json
```

6. Structured before/after dump (Phase 2):

```powershell
stargate-sdd report compare --before agent-output/scratch/search-quality/manual/before.json --after agent-output/scratch/search-quality/manual/after.json --format md
```

Compare JSON summaries (`improved` / `regressed` / per-`goldenId` top paths). Lean `--out` fixtures are for campaign notes; **`report compare` requires `report search` JSON**.

Full operator guide: [`docs/guides/search-quality-manual-tests.md`](../../docs/guides/search-quality-manual-tests.md).

## What an agent can do with the export

- Diff before/after top paths per `goldenId`
- Spot systematic misses (wrong type, wrong channel, empty `topHits`)
- Propose ranking / index / config changes grounded in `rankChannelCounts` and `hitTypes`

Do **not** put campaign scripts under `src/`. Core stays permanent; this folder stays disposable.
