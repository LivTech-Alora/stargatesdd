# Run checklist — lexical A/B

Copy this sheet per campaign. Keep `mode: lexical` and fixed `limit` / `repo`.

## Session

| Field | Value |
|-------|--------|
| Date | |
| Workspace | |
| Index / commit (before) | |
| Index / commit (after) | |
| Change under test | |

## Before run (`runLabel=before`)

| goldenId | Pass? | Top 3 paths | Notes |
|----------|-------|-------------|-------|
| T1 | | | |
| T2 | | | |
| T3 | | | |
| T4 | | | |
| T5 | | | |
| C1 | | | |
| C2 | | | |
| C3 | | | |
| C4 | | | |
| C5 | | | |

Export: `stargate-sdd report search --format json --run-label before …` → `agent-output/scratch/search-quality/<run-id>/before.json`

## After run (`runLabel=after`)

| goldenId | Pass? | Top 3 paths | Notes |
|----------|-------|-------------|-------|
| T1 | | | |
| T2 | | | |
| T3 | | | |
| T4 | | | |
| T5 | | | |
| C1 | | | |
| C2 | | | |
| C3 | | | |
| C4 | | | |
| C5 | | | |

Export: `stargate-sdd report search --format json --run-label after …` → `agent-output/scratch/search-quality/<run-id>/after.json`

## Verdict

| Metric | Before | After |
|--------|--------|-------|
| expectedPathHitRate | | |
| Surprises / regressions | | |
| Follow-up change | | |
