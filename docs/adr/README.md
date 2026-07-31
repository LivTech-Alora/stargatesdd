# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** internal productive release = **lexical** search/grep + **graph neighbors** — **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md). **ADR-0025–0031 Implemented.** No pending product ADRs; ops/dogfood residuals only.

| ADR | Status | Summary |
|-----|--------|---------|
| — | — | No pending ADRs |

**Closed (recent):** [0031](../Archive/adr/0031-indexer-latency-follow-ons.md) (follow-ons skipped — 0030 sufficient), [0030](../Archive/adr/0030-indexer-latency-cheap-change-detection.md) (cheap change detection + latency pack), [0029](../Archive/adr/0029-code-path-exclude-hard-skip.md), [0028](../Archive/adr/0028-explore-lite-multi-hop-neighbors.md), [0027](../Archive/adr/0027-unambiguous-edge-target-id-repair.md), [0026](../Archive/adr/0026-alora-plus-lexical-graph-relations.md), [0025](../Archive/adr/0025-lexical-only-product-cut.md), [0024](../Archive/adr/0024-mcp-response-compact-token-budgets.md), [0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md), [0021](../Archive/adr/0021-search-telemetry-reports.md), [0015](../Archive/adr/0015-alora-plus-code-manual-validation.md)–[0022](../Archive/adr/0022-per-repo-text-exclude-paths.md) as previously listed. Beta exit items 1–5 **done**.

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / messIA generation | **DEFER** | Unlisted from MCP (ADR-0025); code may remain |
| messIA remote embeddings port | **DEFER** | Contract only |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs measured; agent/template refactor later |
| Dogfood G3 (interface ranking bury) | **Done** (no ADR — ranking tweak) | Exact-name base + type boost in `code-lexical-ranking` |
| Method overloads / signatures (UNIQUE collapse) | **DEFER** | Conceptual proof before any ADR; dogfood **G6** |
| Dogfood G4/G5 (gov docs ≠ code; Cursor roots) | **DEFER** | Not core product bugs |
| Custom FTS tokenizer / camelCase split | **DEFER** | Search-quality backlog; not indexer latency |
| VACUUM / aggressive SQLite optimize | **DEFER** | Low priority ops note only |
| Indexer latency follow-ons (single-read, text_fts skip, heartbeat, parse pool) | **DEFER** unless metrics regress | ADR-0031 Phase 0 skipped all |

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
