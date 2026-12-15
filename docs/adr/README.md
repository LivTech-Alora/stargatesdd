# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (`Status: Pending`) → implement with phase checkmarks → on exit criteria met, move to Archive (`Status: Implemented`) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** lexical search/grep + graph neighbors + **identifier hop-1 ranking (ADR-0052)** + **database specialist** + EF entity graph + Alora SQL confidence + VB.NET SQL pass + **lexical text+code(+db) fusion** + **FS watcher auto-reindex** + **user-level install + cwd-derived roots (ADR-0057)** + **watcher ignore harden / NuGet packages walk skip** + **simple gitignore → text-exclude seed** + **VS Code status + Environment panel** + **Claude Code lifecycle adapter O1–O3** + **opt-in hooks in setup** (**ADR-0025–0068 Implemented/Archived** except `0049` VSIX smoke and `0047` Deferred). Folder mounts are removed ([ADR-0061](../Archive/adr/0061-remove-folder-mounts.md)). Still **no** operator semantic/hybrid and **no** listed `stargate_answer`. `messIA` is permanently deprecated ([ADR-0060](../Archive/adr/0060-deprecate-messia-generic-llm-port.md)); the generic LLM HTTP client is recorded in [`../design/improvements-backlog.md`](../design/improvements-backlog.md) as a v2 backlog item. See [north-star](../../.agents/skills/north-star/SKILL.md).

## Active in `docs/adr/`

| ADR | Status | Remaining |
|-----|--------|-----------|
| [0049](./0049-environment-panel-indexing-management.md) | **Pending — VSIX smoke** | Environment panel indexing management (`0.4.0`) in-tree; `extensions/vscode-stargate-status/src/manage-actions.ts` CLI actions verified intact (`indexSelectedUnitsViaCli`, `openProductSetupTerminal`, `manageExcludesViaCli`, `openInAloraMrFusion`, `openDiscoveryConfig`). Close after remote VSIX + panel smoke. |

**Deferred (not Pending NOW):**

| ADR | Status | Summary |
|-----|--------|---------|
| [0047](./0047-database-specialist-alora-daily-readiness.md) | Deferred → improvements | `db` daily readiness (catalog export, recipe, goldens) — draft in [`../design/improvements-backlog.md`](../design/improvements-backlog.md) P1; menu may still offer Include db |

## Closed & Archived (2026-12-14 closeout)

All setup/init localhost HTML pages (`0062` / `setup.html`) were removed by [ADR-0068](../Archive/adr/0068-headless-config-contract-and-cerebro-ui-delegation.md); interactive configuration delegates to Alora MrFusion and automation runs headless (`stargate-sdd init --yes`, `setup --yes`, `ALORA_MANAGED_BY_MRFUSION=1`).

- [0048](../Archive/adr/0048-interactive-alora-product-setup-index-policies.md) — **Implemented** (amended to headless CLI + MrFusion contract; verified by `test/integration/headless-cli-mrfusion-contract.test.ts`).
- [0053](../Archive/adr/0053-discovery-configuration-single-source-of-truth.md) — **Implemented** (`discovery.json` contract; Phase 3 closed with 0048 sign-off).
- [0054](../Archive/adr/0054-operator-mcp-contract.md) — **Implemented** (Phases 1–3; Phase 4 moved to `docs/design/improvements-backlog.md`).
- [0055](../Archive/adr/0055-retrieval-payload-fat-files-graph-paths.md) — **Implemented** (Phases 1–3; Phase 4 moved to `docs/design/improvements-backlog.md`).
- [0057](../Archive/adr/0057-user-level-install-cwd-derived-roots.md) — **Implemented** (headless CLI + MrFusion delegation + two-clone distinct roots/DBs verified by `test/integration/headless-cli-mrfusion-contract.test.ts`).
- [0058](../Archive/adr/0058-optional-alora-plugin.md) — **Implemented** (in-tree `alora` plugin seam).
- [0059](../Archive/adr/0059-alora-method-installer-contract.md) — **Implemented** (`setup --yes` config reuse + JSON contracts).
- [0060](../Archive/adr/0060-deprecate-messia-generic-llm-port.md) — **Implemented (v1)** (`messIA` permanently deprecated + fail-closed `GenericLlmGenerationPort`; v2 HTTP client moved to `docs/design/improvements-backlog.md`).
- [0063](../Archive/adr/0063-index-location-and-seeded-index.md), [0064](../Archive/adr/0064-shared-text-decoding-for-indexing.md), [0065](../Archive/adr/0065-text-fts-delete-by-rowid.md), [0066](../Archive/adr/0066-text-exclusion-setup-picker.md), [0067](../Archive/adr/0067-setup-page-ends-run-after-apply.md), [0068](../Archive/adr/0068-headless-config-contract-and-cerebro-ui-delegation.md), [0061](../Archive/adr/0061-remove-folder-mounts.md), [0056](../Archive/adr/0056-alora-crystal-report-graph.md) (Rejected).

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
