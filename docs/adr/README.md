# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** internal productive release = **lexical** search/grep + **graph neighbors** — **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md). **ADR-0025–0027 Implemented.** Pending: **[0028](./0028-explore-lite-multi-hop-neighbors.md)** (explore-lite / multi-hop).

| ADR | Status | Summary |
|-----|--------|---------|
| [0028](./0028-explore-lite-multi-hop-neighbors.md) | Pending | Explore-lite / multi-hop impact via `stargate_neighbors` hop budget |

**Closed (recent):** [0027](../Archive/adr/0027-unambiguous-edge-target-id-repair.md) (unambiguous `target_id` backfill on index), [0026](../Archive/adr/0026-alora-plus-lexical-graph-relations.md) (alora-plus edges + inbound neighbors), [0025](../Archive/adr/0025-lexical-only-product-cut.md) (lexical-only MCP; unlist answer), [0024](../Archive/adr/0024-mcp-response-compact-token-budgets.md), [0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md), [0021](../Archive/adr/0021-search-telemetry-reports.md), [0015](../Archive/adr/0015-alora-plus-code-manual-validation.md)–[0022](../Archive/adr/0022-per-repo-text-exclude-paths.md) as previously listed. Beta exit items 1–5 **done**.

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / messIA generation | **DEFER** | Unlisted from MCP (ADR-0025); code may remain |
| messIA remote embeddings port | **DEFER** | Contract only |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs (0026/0027) measured; agent/template refactor later |
| Dogfood G2/G3 (type-as-method; interface ranking bury) | **DEFER** until user approves fix/ADR | Logged in dogfood gaps |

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
