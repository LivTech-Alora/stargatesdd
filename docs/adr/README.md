# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** internal productive release = **lexical** search/grep + **graph neighbors** — **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md). **ADR-0025–0034 Implemented in place** (0032–0034 Archive closeout pending user authorization).

| ADR | Status | Summary |
|-----|--------|---------|
| [0032](./0032-satellite-mount-extra-walk-roots.md) | Implemented (in place) | Satellite `extraWalkRoots` / `mounts.json` into parent sqlite; ownership; discover mounts; text under mounts |
| [0033](./0033-cross-mount-graph-resolution.md) | Implemented (in place) | Cross-mount calls/`target_id`; qualified C# `new`; GenerateClaimForDS neighbors (no DLL) |
| [0034](./0034-lexical-ranking-refine-and-regression-goldens.md) | Implemented (in place) | Exact-name token injection; plus goldens 18/18; mount goldens + neighbors regression |

**Execute order:** 0032 → 0033 → 0034 — **done this session**. Archive move only when user authorizes closeout.

**Closed (recent archive):** [0031](../Archive/adr/0031-indexer-latency-follow-ons.md) through [0025](../Archive/adr/0025-lexical-only-product-cut.md) as previously listed. Beta exit items 1–5 **done**.

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / messIA generation | **DEFER** | Unlisted from MCP (ADR-0025); code may remain |
| messIA remote embeddings port | **DEFER** | Contract only |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs measured; agent/template refactor later |
| Dogfood G3 (interface ranking bury) | **Done** | Exact-name base + type boost |
| Method overloads / signatures (UNIQUE collapse) | **DEFER** | Dogfood **G6** |
| Custom FTS tokenizer / camelCase split | **DEFER** | Search-quality backlog |
| Indexer latency follow-ons | **DEFER** unless metrics regress | ADR-0031 skipped |
| DLL / IL reflection for classic interop | **REJECT** | Mounts index source only (ADR-0032/0033) |

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed. Archive move for 0032–0034 only with explicit user authorization.
