# Debate 001 - Ratify ADR-0066, ADR-HUB-003, ADR-176

| Field | Value |
| ----- | ----- |
| Level | L3 (debate-360), opened by /cmd-debate-360 with a named panel |
| Date | 2026-11-30 |
| Branch | stargatesdd feat/repo-registry |
| Drafts | `.agent-bridge/outgoing/BR-MX2POJKW-R3/` (0066, ADR-HUB-003, ADR-176, consolidated) |
| Parents | chief-architect, arch-ai, arch-data, arch-platform, arch-security (added: IP-10 touches sec.patient-data, veto), alora-central-documentation repo owner |
| Priority | data-security > data-integrity > published-contracts > acceptance-criteria > user-experience > performance > simplicity > delivery-time |
| Settings | rounds 2, reply off, models positions/qa haiku, moderator sonnet. maxLevel L2 in the resolved config; L3 opened on the explicit user command. |

## Facts first

`check-debate-facts.ps1`: all cited paths exist in stargatesdd and the hub; `enrichCrossRepoSqlNeighbors` at `src/infrastructure/retrieval/sqlite-retrieval.ts:172`. Not debated.

## Round 1 - Positions

- **A (chief-architect, arch-ai):** ratify as written. `build-index.mjs` already takes `--out`; the ingest copies `catalogToCollectResult` in `db-catalog-ingest.ts#L54-L101`; no 7th MCP tool (ADR-0054); HUB-003 and ADR-176 are text only. About 4 h.
- **B (arch-platform, arch-data, arch-security, hub owner):** ratify with (1) committed, PHI-scanned content only: `git archive origin/develop` plus `--root <export>`, because phi-check runs only on PRs (`checks.yml#L7-L10`, `#L53-L83`); (2) HUB-003 states the `codePaths` dialect, because the schema says only "Glob patterns" (`frontmatter-schema.md#L51`), `validate.mjs#L121` checks only a list, and two live entries use `*` and `**`.

## Round 2 - QA

- A: TRADE-OFF. HUB-003 says "the revision they read"; ADR-0066 read the working tree, which has no single revision on an open docs branch. Missing rule flagged: no hub text says which revision a reader may index.
- B: TRADE-OFF. A `git archive` export has no `node_modules`; `lib.mjs#L3` imports `yaml`, so the export's own tools need `npm ci` (network).

## Ruling

Merge, B in substance. Export `origin/develop` (local ref, no fetch); run the clone's own `tools/build-index.mjs --root <export> --out <dir>`, so the clone's `node_modules` serve and no network is used (fact: `lib.mjs#L8-L11`; byte-identical twice in 2.5 s on 2026-11-30). The export is one fixed revision, which answers QA-A. HUB-003 states `codePaths` are git `:(glob)` pathspecs relative to the alora-plus root, case-sensitive. ADR-176 unchanged.

Decided by: data-security, then published-contracts. Extra cost about 0.5 h, reversible. Confidence: high.

Amendments applied to the drafts on 2026-11-30: 0066 Decision 2, Decision 5, Context, plan; HUB-003 Scope, Decision 3, Not decided, plan, Open questions; ADR-176 Status and Context; consolidated IP-10, open questions, ROI.

## User decides (L4)

Missing rule: which revision any catalog reader may index. Not written in `_meta/branch-flow.md` or `_meta/phi-rules.md`.

Options offered: only `develop`; `develop` and `release/**`; any committed ref with a local phi-check.

User choice (free text): the ref changes per ticket. alora-method creates a mirror docs branch per ticket to keep docs in sync with the code, so readers must index that branch, not a stale base.

Evidence: alora-method `alora/operations/alora-method-operation-central-docs/references/modes.md` (docs branch has the same name as the code branch for ticket and hotfix branches); hub `tools/phi-check.mjs` accepts `--root`.

Applied: 0066 decisions 2 to 4 (mirror ref, else `origin/develop`; `git archive <ref>`; phi-check on a non-`develop`, non-`release/*` ref before ingest; cache key is the exported SHA). HUB-003 decision 4 (reader revision rule, to `_meta/branch-flow.md`). ADR-176 decision 3 (mirror branch name is a reader contract). Consolidated IP-07, IP-10, IP-11, ROI (5.75 h).

decidedBy: jborras <jborras@alorahealth.com>

## User revision (L4), 2026-11-30

User choice (free text): drop the phi-check in StarGate, because the central-docs writer skill already runs it before commit. Refresh the docs catalog with the same mechanism as code: on a branch switch, reindex what changed.

Effect: supersedes the export step and the reader phi-check ruled above. StarGate indexes the hub clone's checked-out branch, rebuilds the catalog on a watcher event, and re-ingests only catalog files whose content hash changed (ADR-0040, ADR-0042, ADR-0064).

Evidence: alora-method `alora/operations/alora-method-operation-central-docs/references/writing-rules.md` runs `phi-check`; `src/infrastructure/indexing/fs-index-watcher.ts` and `index-orchestrator.ts` (content hash, dirty files only).

Applied: 0066 status and decisions 2 to 4, plan; HUB-003 decision 4; ADR-176 context; consolidated IP-10, P2, ROI (5.25 h).

decidedBy: jborras <jborras@alorahealth.com>
