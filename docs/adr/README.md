# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Beta scope (NOW):** MCP install + multi-repo + **lexical** text/code search — **no LLM**. See [north-star](../../.agents/skills/north-star/SKILL.md) and [`../CONTINUITY.md`](../CONTINUITY.md).

| ADR | Status | Summary |
|-----|--------|---------|
| [0024](./0024-mcp-response-compact-token-budgets.md) | Pending | Lean MCP retrieval payloads: snippet caps, omit empties, minified JSON, opt-in `detail=full` |

**Recommended execution order:** [0024](./0024-mcp-response-compact-token-budgets.md) (token-first post-Beta). **Closed (recent):** [0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) (VS Code + Claude Code extension primary; live docs hygiene), [0021](../Archive/adr/0021-search-telemetry-reports.md) (search telemetry + `report search` / `report compare`; Phase 3 LLM eval deferred), [0015](../Archive/adr/0015-alora-plus-code-manual-validation.md), [0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md), [0017](../Archive/adr/0017-operator-distribution-npx-init.md), [0018](../Archive/adr/0018-interactive-setup-multi-client-mcp.md), [0019](../Archive/adr/0019-workspace-sync-auto-index-policy.md), [0020](../Archive/adr/0020-durable-index-jobs-resume-on-boot.md), [0022](../Archive/adr/0022-per-repo-text-exclude-paths.md). Beta exit items 1–5 **done**.

## LLM / answer / embeddings — DEFER (post Beta)

No separate pending ADR for LLM integration. Existing code paths and archived ADRs (e.g. QueryNormalizer, answer vertical search, provider ports) may remain; **do not schedule** these as Beta NOW work:

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Beta = search without LLM; eval later only if worth it |
| `stargate_answer` / messIA generation | **DEFER** | Not a Beta exit item |
| messIA remote embeddings port | **DEFER** | Contract only; not Beta |
| Embedding-queue suppress-when-disabled / boot embedding drain | **DEFER** | LLM-path debt; lexical Beta must not depend on it |
| ADR-0021 Phase 3 dashboards / LLM eval | **DEFER** | Non-goal for Implemented 0021; post-Beta only if worth it |

When a pending ADR mentions answer/embeddings, treat those bullets as post-Beta unless they block pure lexical validation.

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

| Section | Content |
|---------|---------|
| Status / Date | Pending until moved to Archive |
| Context | Why now |
| Decision | What we chose |
| Non-goals | Explicit outs |
| Phases | `[ ]` / `[~]` / `[x]` checklist |
| Exit criteria | Tests (`npm test`) + observable outcomes |
| Pending | Core / open questions / nice-to-have |
| Next-session prompt | Starting state · objective · pending buckets · exit criteria |

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
