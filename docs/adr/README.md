# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** lexical search/grep + graph neighbors + **database specialist** + EF entity graph + Alora SQL confidence + VB classic mounts + **lexical text+code(+db) fusion** (**ADR-0025–0039 Implemented**). Still **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md).

| ADR | Status | Summary |
|-----|--------|---------|
| *(none)* | — | No live Pending ADRs. Last closed: [0039](../Archive/adr/0039-lexical-text-code-result-fusion.md) (RRF fuse on `stargate_search`). |

**Portfolio note (2026-08-03):** `inspect-adrs.js` reports **zero** live Pending ADRs after ADR-0039 closeout. LLM/answer/embeddings rows below stay **DEFER**.

**Closed (recent archive):** [0039](../Archive/adr/0039-lexical-text-code-result-fusion.md), [0038](../Archive/adr/0038-vbnet-classic-mounts-lexical-graph.md), [0037](../Archive/adr/0037-alora-sql-call-site-confidence.md), [0036](../Archive/adr/0036-ef6-entity-graph-enricher.md), [0035](../Archive/adr/0035-database-specialist-ssdt-lexical-graph.md), [0034](../Archive/adr/0034-lexical-ranking-refine-and-regression-goldens.md) through [0025](../Archive/adr/0025-lexical-only-product-cut.md). Beta exit items 1–5 **done**.

## Batch execute later (ordered)

No live Pending NOW ADRs. Re-run `inspect-adrs.js` before scheduling a new batch.

| Order | ADR | Architect | Depends on | Notes |
|------:|-----|-----------|------------|-------|
| — | — | — | — | Queue empty after 0039 Implemented. |

**Out of batch (do not schedule):** DEFER LLM bucket (Ollama, QueryNormalizer, answer/messIA, semantic/hybrid); REJECT dual-Claude ranking debate; optional ops (plus reindex, multi-SSDT) without ADR unless user opens one.

## Next-cut order (recommended)

1. Optional operator fuse smoke on VS Code + Claude Code (`fuse: true` / `fuseSpecialists`).
2. Optional plus reindex after StarGate upgrades that change enrichers.
3. Optional backlog: multi-SSDT units, catalog drift report, weak-body `SP_`, G6 overloads — only with explicit OK.
4. Continue VS Code + Claude Code client smokes on ticket workspaces as needed.

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / messIA generation | **DEFER** | Unlisted from MCP (ADR-0025); code may remain |
| messIA remote embeddings port | **DEFER** | Contract only |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| Dual Claude / subagent ranking debate | **REJECT** | Token cost, non-deterministic; use ADR-0039 StarGate fusion |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs measured; agent/template refactor later |
| Dogfood G3 (interface ranking bury) | **Done** | Exact-name base + type boost |
| Method overloads / signatures (UNIQUE collapse) | **DEFER** | Dogfood **G6** |
| Custom FTS tokenizer / camelCase split | **DEFER** | Search-quality backlog |
| Indexer latency follow-ons | **DEFER** unless metrics regress | ADR-0031 skipped |
| DLL / IL reflection for classic interop | **REJECT** | Mounts index source only (ADR-0032/0033) |
| Live `Invoke-Sqlcmd` inside StarGate indexer | **REJECT v1** | Use SSDT files; optional offline JSON ingest (0035 Phase 6) |
| Weak-body `SP_` SQL names | **DEFER** | ADR-0037 — avoid `sp_*` noise; API-first covers execute sites |
| Tree-sitter VB WASM / full MVC·EF·Ninject VB | **DEFER** | ADR-0038 closed with custom regex + SQL pass only |
| Thin Claude fuse skill (docs only) | **DEFER** | ADR-0039 follow-on; non-blocking |

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
