# Search quality harness (disposable)

**Safe to delete this folder** after the Beta lexical A/B campaign.

This kit is **not** part of the published npm package (`package.json` `files` is dist-only aside from README / uninstall). It only helps operators run manual training with the permanent core:

- Lean retrieval telemetry (`topHits`, tags) from `stargate_search`
- CLI export: `stargate-sdd report search --format json|md`

## Contents

| Path | Purpose |
|------|---------|
| `goldens.json` | Self-dogfood golden queries (T1…T5 / C1…C5) |
| `goldens-alora.json` | alora-plus code golden queries (A/S/SE/D/U ids) |
| `run-goldens.mjs` | Disposable runner — `--run-label`, `--goldens`, `--repo` |
| `run-checklist.md` | Before/after recording sheet |
| `runs/` | Local report dumps (gitignored) |

## How to run

1. Fill `goldens.json` for the workspace under test.
2. Ensure the target repo is indexed (`stargate_status` → `lexicalReady`).
3. Run each golden via MCP `stargate_search` with `mode: "lexical"` plus tags:

```json
{
  "query": "<from goldens>",
  "specialist": "code",
  "repo": "<repo path>",
  "mode": "lexical",
  "limit": 10,
  "runLabel": "before",
  "goldenId": "C1",
  "expectedPath": "optional/path/fragment",
  "operatorNote": "optional note"
}
```

4. Apply ranking/index change; re-run with `"runLabel": "after"`.
5. Export:

```powershell
stargate-sdd report search --format json --workspace <workspace> --mode lexical --run-label before --limit 100 > tools/search-quality/runs/before.json
stargate-sdd report search --format md --workspace <workspace> --mode lexical --run-label after --limit 100 > tools/search-quality/runs/after.md
```

6. Compare JSON summaries (`byGoldenId`, `expectedPathHitRate`, per-event `topHits`).

Full operator guide: [`docs/guides/search-quality-manual-tests.md`](../../docs/guides/search-quality-manual-tests.md).

## What an agent can do with the export

- Diff before/after top paths per `goldenId`
- Spot systematic misses (wrong type, wrong channel, empty `topHits`)
- Propose ranking / index / config changes grounded in `rankChannelCounts` and `hitTypes`

Do **not** put campaign scripts under `src/`. Core stays permanent; this folder stays disposable.
